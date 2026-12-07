# Renders the server configuration module offline and parses the results as YAML, so template
# mistakes (indentation, quoting) fail here instead of on the server.

run "renders_valid_cloud_init_and_compose" {
  command = plan

  module {
    source = "./modules/server-config"
  }

  variables {
    env = {
      NODE_ENV          = "production"
      AUTH_MODE         = "entra"
      DATABASE_URL      = "postgres://root:secret@db.internal:5432/postgres"
      ATLAS_SECRETS_KEY = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
    }
    images = {
      api     = "registry.example/atlas365/api:abc1234"
      worker  = "registry.example/atlas365/worker:abc1234"
      migrate = "registry.example/atlas365/migrate:abc1234"
      web     = "registry.example/atlas365/web:abc1234"
    }
    postgres_ca       = <<-EOT
      -----BEGIN CERTIFICATE-----
      RDSCA
      -----END CERTIFICATE-----
    EOT
    redis_ca          = <<-EOT
      -----BEGIN CERTIFICATE-----
      REDISCA
      -----END CERTIFICATE-----
    EOT
    registry_server   = "registry.example"
    registry_username = "deploy"
    registry_password = "p@ss\"word"
  }

  assert {
    condition     = [for f in yamldecode(output.cloud_init).write_files : f.path] == ["/etc/atlas365/atlas365.env", "/etc/atlas365/postgres-ca.pem", "/etc/atlas365/redis-ca.pem", "/opt/atlas365/docker-compose.yml", "/root/.atlas365-registry-password"]
    error_message = "cloud-init must be valid YAML and write the configuration files."
  }
  assert {
    condition     = [for f in yamldecode(output.cloud_init).write_files : f.permissions if startswith(f.path, "/etc/atlas365/atlas365.env") || startswith(f.path, "/root/")] == ["0600", "0600"]
    error_message = "Files with secrets must be root-only."
  }
  assert {
    condition     = [for f in yamldecode(output.cloud_init).write_files : f.content if f.path == "/etc/atlas365/atlas365.env"][0] == "ATLAS_SECRETS_KEY=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=\nAUTH_MODE=entra\nDATABASE_URL=postgres://root:secret@db.internal:5432/postgres\nNODE_ENV=production\n"
    error_message = "The env file must contain exactly the given variables, one per line."
  }
  assert {
    condition     = [for f in yamldecode(output.cloud_init).write_files : f.content if f.path == "/etc/atlas365/postgres-ca.pem"][0] == "-----BEGIN CERTIFICATE-----\nRDSCA\n-----END CERTIFICATE-----\n"
    error_message = "The database CA must be written unchanged."
  }
  assert {
    condition     = [for f in yamldecode(output.cloud_init).write_files : f.content if f.path == "/root/.atlas365-registry-password"][0] == "p@ss\"word"
    error_message = "The registry password must survive YAML quoting."
  }
  assert {
    condition     = yamldecode([for f in yamldecode(output.cloud_init).write_files : f.content if f.path == "/opt/atlas365/docker-compose.yml"][0]).services.migrate.image == "registry.example/atlas365/migrate:abc1234"
    error_message = "The embedded Compose file must stay valid YAML."
  }
  assert {
    condition     = yamldecode(output.compose).services.api.depends_on.migrate.condition == "service_completed_successfully" && yamldecode(output.compose).services.web.depends_on.api.condition == "service_healthy"
    error_message = "Migrations run before the API; the web container waits for a healthy API."
  }
  assert {
    condition     = !contains(keys(yamldecode(output.compose).services.api), "ports") && yamldecode(output.compose).services.web.ports == ["8080:8080"]
    error_message = "Only the web container is published on the server."
  }
  assert {
    condition     = alltrue([for s in ["api", "worker", "migrate", "web"] : yamldecode(output.compose).services[s].read_only && contains(yamldecode(output.compose).services[s].cap_drop, "ALL")])
    error_message = "All containers run with a read-only root file system and no capabilities."
  }
  assert {
    condition     = !anytrue([for v in yamldecode(output.compose).services.api.volumes : startswith(v, "/data")]) && !strcontains(output.cloud_init, "/dev/vdb")
    error_message = "The server keeps no data: no data disk and no document volume."
  }
}
