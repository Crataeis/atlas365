# Renders the server's cloud-init and Docker Compose configuration. No cloud resources, so the
# rendering is testable offline (tests/server-config.tftest.hcl).

variable "env" {
  description = "Application environment variables (written to a root-only env file)."
  type        = map(string)
  sensitive   = true
}

variable "images" {
  description = "Image references by target: api, worker, migrate, web."
  type        = map(string)
}

variable "postgres_ca" {
  description = "PEM CA certificate of the database server."
  type        = string
}

variable "redis_ca" {
  description = "PEM CA certificate of the Redis server."
  type        = string
}

variable "registry_server" {
  type = string
}

variable "registry_username" {
  type = string
}

variable "registry_password" {
  type      = string
  sensitive = true
}

locals {
  compose = templatefile("${path.module}/templates/docker-compose.yml.tftpl", { image = var.images })
}

output "compose" {
  value = local.compose
}

output "cloud_init" {
  sensitive = true
  value = templatefile("${path.module}/templates/cloud-init.yaml.tftpl", {
    env_file          = join("\n", [for k in sort(keys(var.env)) : "${k}=${var.env[k]}"])
    compose_file      = local.compose
    postgres_ca       = var.postgres_ca
    redis_ca          = var.redis_ca
    registry_server   = var.registry_server
    registry_username = var.registry_username
    registry_password = var.registry_password
  })
}
