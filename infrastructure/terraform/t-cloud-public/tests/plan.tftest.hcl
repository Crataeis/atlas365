# Offline checks (no cloud credentials): `terraform init -backend=false && terraform test`.
# The provider is mocked: these runs check variables, rendered server configuration and network
# rules, not that T Cloud Public accepts the resources.

mock_provider "opentelekomcloud" {
  mock_data "opentelekomcloud_images_image_v2" {
    defaults = { id = "00000000-0000-0000-0000-00000000ubun" }
  }
  mock_data "opentelekomcloud_lb_flavor_v3" {
    defaults = { id = "00000000-0000-0000-0000-0000000l7fla" }
  }
  mock_data "opentelekomcloud_dcs_certificate_v2" {
    defaults = { certificate = "-----BEGIN CERTIFICATE-----\nREDISCA\n-----END CERTIFICATE-----\n" }
  }
}

override_data {
  target          = data.opentelekomcloud_dcs_certificate_v2.redis
  override_during = plan
  values          = { certificate = "REDISCA-PEM" }
}

override_resource {
  target          = opentelekomcloud_rds_instance_v3.postgres
  override_during = plan
  values          = { private_fqdn = "rds-atlas365.internal.example", private_ips = ["10.50.2.10"] }
}

override_resource {
  target          = opentelekomcloud_dcs_instance_v2.redis
  override_during = plan
  values          = { id = "dcs-test-id", domain_name = "redis-atlas365.dcs.internal.example" }
}

override_resource {
  target          = opentelekomcloud_networking_secgroup_v2.app
  override_during = plan
  values          = { id = "sg-app-test-id", name = "sg-atlas365-app" }
}

override_resource {
  target          = random_password.postgres
  override_during = plan
  values          = { result = "PgPass1234567890abcdefABCDEF1234" }
}

override_resource {
  target          = random_password.redis
  override_during = plan
  values          = { result = "RedisPass123456789abcdefABCDEF12" }
}

override_resource {
  target          = random_bytes.secrets_key
  override_during = plan
  values          = { base64 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=" }
}

override_resource {
  target          = random_string.bucket_suffix
  override_during = plan
  values          = { result = "a1b2c3d4" }
}

override_resource {
  target          = opentelekomcloud_identity_user_v3.storage
  override_during = plan
  values          = { id = "storage-user-id", domain_id = "account-domain-id" }
}

override_resource {
  target          = opentelekomcloud_identity_credential_v3.storage
  override_during = plan
  values          = { access = "GENERATEDACCESSKEY", secret = "generated-secret-key" }
}

override_data {
  target          = data.opentelekomcloud_identity_auth_scope_v3.current
  override_during = plan
  values          = { project_domain_id = "deployer-domain-id" }
}

variables {
  project_name        = "eu-de_atlas365"
  ssh_public_key      = "ssh-ed25519 AAAATEST admin"
  domain_name         = "atlas365.example.nl"
  tls_certificate     = "-----BEGIN CERTIFICATE-----\nSITE\n-----END CERTIFICATE-----\n"
  tls_private_key     = "-----BEGIN PRIVATE KEY-----\nKEY\n-----END PRIVATE KEY-----\n"
  image_repository    = "registry.gitlab.com/group/atlas365/"
  image_tag           = "abc1234"
  registry_server     = "registry.gitlab.com"
  registry_username   = "deploy"
  registry_password   = "not-a-real-token"
  entra_tenant_id     = "11111111-1111-1111-1111-111111111111"
  entra_api_audience  = "api://atlas365"
  entra_api_scope     = "api://atlas365/access_as_user"
  entra_spa_client_id = "22222222-2222-2222-2222-222222222222"
}

run "stage_1_creates_data_services_without_a_server" {
  command = plan

  assert {
    condition     = length(opentelekomcloud_compute_instance_v2.app) == 0 && length(opentelekomcloud_lb_member_v3.app) == 0
    error_message = "Stage 1 must not create the application server."
  }
  assert {
    condition     = opentelekomcloud_rds_instance_v3.postgres.ssl_enable == true && opentelekomcloud_dcs_instance_v2.redis.ssl_enable == true
    error_message = "PostgreSQL and Redis must use TLS."
  }
  assert {
    condition     = opentelekomcloud_rds_postgres_extension_v3.vector.extension_name == "vector"
    error_message = "pgvector must be installed."
  }
  assert {
    condition     = opentelekomcloud_dcs_instance_v2.redis.enable_whitelist == true && tolist(opentelekomcloud_dcs_instance_v2.redis.whitelist)[0].ip_list == tolist(["10.50.1.0/24"])
    error_message = "Redis must only accept the application subnet."
  }
  assert {
    condition     = opentelekomcloud_networking_secgroup_rule_v2.db_from_app.port_range_min == 5432 && opentelekomcloud_networking_secgroup_rule_v2.db_from_app.remote_group_id == "sg-app-test-id"
    error_message = "PostgreSQL must only accept the application security group."
  }
  assert {
    condition     = opentelekomcloud_networking_secgroup_rule_v2.app_web_from_lb.remote_ip_prefix == "10.50.1.0/24" && length(opentelekomcloud_networking_secgroup_rule_v2.app_ssh) == 0
    error_message = "The server must only accept the load balancer (and no SSH by default)."
  }
  assert {
    condition     = opentelekomcloud_lb_listener_v3.https.protocol == "HTTPS" && opentelekomcloud_lb_policy_v3.redirect_to_https.action == "REDIRECT_TO_LISTENER"
    error_message = "Only HTTPS may serve traffic; HTTP must redirect."
  }
  assert {
    condition     = opentelekomcloud_obs_bucket.documents.bucket == "atlas365-documents-a1b2c3d4" && opentelekomcloud_obs_bucket.documents.acl == "private" && opentelekomcloud_obs_bucket.documents.versioning == true
    error_message = "Documents go to a private, versioned bucket."
  }
  assert {
    condition     = opentelekomcloud_obs_bucket.documents.server_side_encryption[0].algorithm == "kms" && opentelekomcloud_obs_bucket.documents.lifecycle_rule[0].noncurrent_version_expiration == toset([{ days = 30 }])
    error_message = "The bucket is encrypted with KMS and old versions expire after the retention period."
  }
  assert {
    condition     = opentelekomcloud_identity_user_v3.storage[0].access_type == "programmatic"
    error_message = "The storage user has no console access."
  }
  assert {
    condition = jsondecode(opentelekomcloud_obs_bucket_policy.documents.policy) == {
      Statement = [{
        Sid       = "AtlasDocumentObjects"
        Effect    = "Allow"
        Principal = { ID = ["domain/account-domain-id:user/storage-user-id"] }
        Action    = ["GetObject", "PutObject", "DeleteObject"]
        Resource  = ["atlas365-documents-a1b2c3d4/*"]
      }]
    }
    error_message = "Only the storage user may read, write and delete objects in the bucket."
  }
}

run "stage_2_requires_the_database_ca" {
  command = plan

  variables {
    deploy_app = true
  }

  expect_failures = [var.postgres_ca_certificate]
}

run "stage_2_configures_a_production_server" {
  command = plan

  variables {
    deploy_app              = true
    postgres_ca_certificate = "-----BEGIN CERTIFICATE-----RDSCA-----END CERTIFICATE-----"
  }

  assert {
    condition     = length(opentelekomcloud_compute_instance_v2.app) == 1 && length(opentelekomcloud_vpc_eip_v1.ssh) == 0
    error_message = "Stage 2 creates one server without a public IP."
  }
  assert {
    condition     = local.app_env.DATABASE_URL == "postgres://root:PgPass1234567890abcdefABCDEF1234@rds-atlas365.internal.example:5432/postgres" && local.app_env.REDIS_URL == "rediss://:RedisPass123456789abcdefABCDEF12@redis-atlas365.dcs.internal.example:6379"
    error_message = "The server must connect to PostgreSQL by its private name and to Redis over TLS."
  }
  assert {
    condition     = local.app_env.DATABASE_SSL == "true" && local.app_env.DATABASE_SSL_CA_FILE == "/etc/atlas365/postgres-ca.pem" && local.app_env.REDIS_TLS_CA_FILE == "/etc/atlas365/redis-ca.pem"
    error_message = "Database and Redis certificates must be verified with their CA files."
  }
  assert {
    condition     = local.app_env.AUTH_MODE == "entra" && local.app_env.NODE_ENV == "production" && local.app_env.WEB_ORIGINS == "https://atlas365.example.nl" && local.app_env.TRUST_PROXY == "2" && local.app_env.DATABASE_MIGRATE_ON_START == "false"
    error_message = "Production settings: Entra authentication, the public origin, two proxy hops, migrations by the migrate container."
  }
  assert {
    condition     = yamldecode(module.server_config.compose).services.api.image == "registry.gitlab.com/group/atlas365/api:abc1234"
    error_message = "The server must run the release images."
  }
  assert {
    condition     = local.app_env.STORAGE_DRIVER == "s3" && local.app_env.S3_BUCKET == "atlas365-documents-a1b2c3d4" && local.app_env.S3_REGION == "eu-de" && local.app_env.S3_ENDPOINT == "https://obs.eu-de.otc.t-systems.com" && !contains(keys(local.app_env), "STORAGE_DIR")
    error_message = "Documents must be stored in the OBS bucket."
  }
  assert {
    condition     = local.app_env.AWS_ACCESS_KEY_ID == "GENERATEDACCESSKEY" && local.app_env.AWS_SECRET_ACCESS_KEY == "generated-secret-key"
    error_message = "The server must use the storage user's access key."
  }
  assert {
    condition     = length(opentelekomcloud_compute_instance_v2.app[0].block_device) == 1
    error_message = "The server only has its system disk: it keeps no data."
  }
}

run "uses_an_existing_storage_user" {
  command = plan

  variables {
    deploy_app                = true
    postgres_ca_certificate   = "-----BEGIN CERTIFICATE-----\nRDSCA\n-----END CERTIFICATE-----\n"
    storage_user_id           = "existing-user-id"
    storage_access_key_id     = "EXISTINGACCESSKEY"
    storage_secret_access_key = "existing-secret"
    storage_bucket_name       = "acme-atlas365-documents"
    obs_endpoint              = "https://obs.example.otc.t-systems.com"
  }

  assert {
    condition     = length(opentelekomcloud_identity_user_v3.storage) == 0 && length(opentelekomcloud_identity_credential_v3.storage) == 0
    error_message = "No IAM user is created when one is passed in."
  }
  assert {
    condition     = jsondecode(opentelekomcloud_obs_bucket_policy.documents.policy).Statement[0].Principal.ID == ["domain/deployer-domain-id:user/existing-user-id"]
    error_message = "The bucket policy must grant the existing user in the deployer's account."
  }
  assert {
    condition     = local.app_env.AWS_ACCESS_KEY_ID == "EXISTINGACCESSKEY" && local.app_env.S3_BUCKET == "acme-atlas365-documents" && local.app_env.S3_ENDPOINT == "https://obs.example.otc.t-systems.com"
    error_message = "The server must use the given key, bucket and endpoint."
  }
}

run "rejects_an_incomplete_storage_user" {
  command = plan

  variables {
    storage_access_key_id = "EXISTINGACCESSKEY"
  }

  expect_failures = [var.storage_secret_access_key]
}

run "rejects_a_bucket_name_with_periods" {
  command = plan

  variables {
    storage_bucket_name = "atlas365.documents"
  }

  expect_failures = [var.storage_bucket_name]
}

run "ssh_access_is_opt_in" {
  command = plan

  variables {
    deploy_app              = true
    postgres_ca_certificate = "-----BEGIN CERTIFICATE-----\nRDSCA\n-----END CERTIFICATE-----\n"
    ssh_allowed_cidrs       = ["198.51.100.7/32"]
  }

  assert {
    condition     = length(opentelekomcloud_vpc_eip_v1.ssh) == 1 && opentelekomcloud_networking_secgroup_rule_v2.app_ssh["198.51.100.7/32"].port_range_min == 22
    error_message = "SSH must only be opened for the listed ranges."
  }
}

run "a_rotated_secrets_key_replaces_the_generated_one" {
  command = plan

  variables {
    atlas_secrets_key = "HyAhIiMkJSYnKCkqKywtLi8wMTIzNDU2Nzg5Ojs8PT4="
  }

  assert {
    condition     = local.app_env.ATLAS_SECRETS_KEY == "HyAhIiMkJSYnKCkqKywtLi8wMTIzNDU2Nzg5Ojs8PT4="
    error_message = "After a rotation the server must receive the new key."
  }
}

run "rejects_a_malformed_secrets_key" {
  command = plan

  variables {
    atlas_secrets_key = "c2hvcnQ="
  }

  expect_failures = [var.atlas_secrets_key]
}

run "stage_1_uses_the_generated_secrets_key" {
  command = plan

  assert {
    condition     = local.app_env.ATLAS_SECRETS_KEY == "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
    error_message = "Without a rotated key, the generated key is used."
  }
}
