locals {
  tags = merge({ application = "atlas365", managed_by = "terraform" }, var.tags)

  public_url = "https://${var.domain_name}"
  image      = { for t in ["api", "worker", "migrate", "web"] : t => "${trimsuffix(var.image_repository, "/")}/${t}:${var.image_tag}" }
}

# --- Generated secrets --------------------------------------------------------------------------
# This provider has no write-only arguments, so these values are stored in the Terraform state
# (protect the state bucket). Letters and digits only, so they can be embedded in URLs.

resource "random_password" "postgres" {
  length      = 32
  special     = false
  min_lower   = 4
  min_upper   = 4
  min_numeric = 4
}

resource "random_password" "redis" {
  length      = 32
  special     = false
  min_lower   = 4
  min_upper   = 4
  min_numeric = 4
}

# AES-256-GCM key for secrets stored in the database (AI provider keys, MCP credentials).
# Rotate it with the rotate-secrets command (docs/development/operations.md); keep a copy outside
# the state as well (it is shown by `terraform output -raw atlas_secrets_key`).
resource "random_bytes" "secrets_key" {
  length = 32
}

locals {
  # After a rotation (rotate-secrets command) the new key is passed in var.atlas_secrets_key.
  secrets_key = var.atlas_secrets_key != "" ? var.atlas_secrets_key : random_bytes.secrets_key.base64
}
