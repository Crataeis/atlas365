# Key Vault holds every runtime secret. Container Apps read them with the application identity
# (Key Vault references); nothing secret is written into app definitions.
resource "azurerm_key_vault" "main" {
  name                          = "kv-${var.name}-${substr(var.environment, 0, 4)}-${local.suffix}"
  location                      = azurerm_resource_group.main.location
  resource_group_name           = azurerm_resource_group.main.name
  tenant_id                     = data.azurerm_client_config.current.tenant_id
  sku_name                      = "standard"
  rbac_authorization_enabled    = true
  purge_protection_enabled      = true
  soft_delete_retention_days    = 90
  public_network_access_enabled = true # restricted to deployer_ip_ranges below

  network_acls {
    default_action = "Deny"
    bypass         = "AzureServices"
    ip_rules       = var.deployer_ip_ranges
  }

  tags = local.tags
}

resource "azurerm_private_endpoint" "keyvault" {
  name                = "pe-${local.prefix}-kv"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  subnet_id           = azurerm_subnet.private_endpoints.id
  tags                = local.tags

  private_service_connection {
    name                           = "keyvault"
    private_connection_resource_id = azurerm_key_vault.main.id
    subresource_names              = ["vault"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "keyvault"
    private_dns_zone_ids = [azurerm_private_dns_zone.zones["keyvault"].id]
  }
}

resource "azurerm_role_assignment" "deployer_secrets_officer" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

resource "azurerm_role_assignment" "app_secrets_user" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Secrets User"
  principal_id         = azurerm_user_assigned_identity.app.principal_id
  principal_type       = "ServicePrincipal"
}

# Role assignments take a short while to apply to the data plane.
resource "time_sleep" "rbac_propagation" {
  create_duration = "60s"
  depends_on      = [azurerm_role_assignment.deployer_secrets_officer, azurerm_role_assignment.app_secrets_user]
}

# --- Secrets ---------------------------------------------------------------------------------

# AES-256-GCM key for secrets stored in the database. Written once (value_wo_version = 1) and
# never read back by Terraform: rotate it with the rotate-secrets command (docs/development/operations.md),
# then store the new value in Key Vault yourself.
ephemeral "random_bytes" "secrets_key" {
  length = 32
}

resource "azurerm_key_vault_secret" "secrets_key" {
  name             = "atlas-secrets-key"
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = ephemeral.random_bytes.secrets_key.base64
  value_wo_version = 1
  content_type     = "base64; 32 bytes"
  depends_on       = [time_sleep.rbac_propagation]
}

resource "azurerm_key_vault_secret" "database_url" {
  name             = "database-url"
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = "postgres://${local.postgres_admin}:${ephemeral.random_password.postgres.result}@${azurerm_postgresql_flexible_server.main.fqdn}:5432/${azurerm_postgresql_flexible_server_database.atlas365.name}" # TLS: DATABASE_SSL=true
  value_wo_version = var.postgres_password_version
  depends_on       = [time_sleep.rbac_propagation]
}

resource "azurerm_key_vault_secret" "redis_url" {
  name         = "redis-url"
  key_vault_id = azurerm_key_vault.main.id
  value        = "rediss://:${azurerm_managed_redis.main.default_database[0].primary_access_key}@${azurerm_managed_redis.main.hostname}:${azurerm_managed_redis.main.default_database[0].port}"
  depends_on   = [time_sleep.rbac_propagation]
}

resource "azurerm_key_vault_secret" "registry_password" {
  name             = "registry-password"
  key_vault_id     = azurerm_key_vault.main.id
  value_wo         = var.registry_password
  value_wo_version = var.registry_password_version
  depends_on       = [time_sleep.rbac_propagation]
}
