# The administrator password is generated for each apply but only written to Azure (write-only
# argument) when postgres_password_version changes, so it never lands in the Terraform state.
ephemeral "random_password" "postgres" {
  length      = 40
  special     = false
  min_lower   = 4
  min_upper   = 4
  min_numeric = 4
}

locals {
  postgres_admin = "atlas365admin"
}

resource "azurerm_postgresql_flexible_server" "main" {
  name                = "psql-${local.prefix}-${local.suffix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  version             = "17"
  sku_name            = var.postgres_sku
  storage_mb          = var.postgres_storage_mb
  auto_grow_enabled   = true

  delegated_subnet_id           = azurerm_subnet.postgres.id
  private_dns_zone_id           = azurerm_private_dns_zone.zones["postgres"].id
  public_network_access_enabled = false

  administrator_login               = local.postgres_admin
  administrator_password_wo         = ephemeral.random_password.postgres.result
  administrator_password_wo_version = var.postgres_password_version

  authentication {
    password_auth_enabled         = true
    active_directory_auth_enabled = false
  }

  backup_retention_days        = var.postgres_backup_retention_days
  geo_redundant_backup_enabled = false

  dynamic "high_availability" {
    for_each = var.postgres_high_availability ? [1] : []
    content {
      mode = "ZoneRedundant"
    }
  }

  tags = local.tags

  lifecycle {
    prevent_destroy = true
    ignore_changes  = [zone, high_availability[0].standby_availability_zone]
  }

  depends_on = [azurerm_private_dns_zone_virtual_network_link.zones]
}

resource "azurerm_postgresql_flexible_server_database" "atlas365" {
  name      = "atlas365"
  server_id = azurerm_postgresql_flexible_server.main.id
  charset   = "UTF8"
  collation = "en_US.utf8"

  lifecycle {
    prevent_destroy = true
  }
}

# pgvector must be allow-listed before the first migration runs CREATE EXTENSION vector.
resource "azurerm_postgresql_flexible_server_configuration" "extensions" {
  name      = "azure.extensions"
  server_id = azurerm_postgresql_flexible_server.main.id
  value     = "VECTOR"
}

resource "azurerm_postgresql_flexible_server_configuration" "require_tls" {
  name      = "require_secure_transport"
  server_id = azurerm_postgresql_flexible_server.main.id
  value     = "ON"
}

# Connection and checkpoint logging plus connection throttling (brute-force protection).
resource "azurerm_postgresql_flexible_server_configuration" "server" {
  for_each = {
    "log_connections"            = "ON"
    "log_disconnections"         = "ON"
    "log_checkpoints"            = "ON"
    "connection_throttle.enable" = "ON"
  }
  name      = each.key
  server_id = azurerm_postgresql_flexible_server.main.id
  value     = each.value
}
