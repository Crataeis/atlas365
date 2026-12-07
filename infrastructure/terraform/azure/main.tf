data "azurerm_client_config" "current" {}

resource "random_string" "suffix" {
  length  = 5
  upper   = false
  special = false
}

locals {
  suffix = random_string.suffix.result
  prefix = "${var.name}-${var.environment}"
  tags   = merge({ application = "atlas365", environment = var.environment, managed_by = "terraform" }, var.tags)

  api_app_name = "ca-${var.name}-api"
  web_app_name = "ca-${var.name}-web"

  # Computed from the environment's domain (not from the apps) to avoid a dependency cycle.
  web_url          = var.public_url != "" ? trimsuffix(var.public_url, "/") : "https://${local.web_app_name}.${azurerm_container_app_environment.main.default_domain}"
  api_internal_url = "https://${local.api_app_name}.internal.${azurerm_container_app_environment.main.default_domain}"
}

resource "azurerm_resource_group" "main" {
  name     = "rg-${local.prefix}"
  location = var.location
  tags     = local.tags
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-${local.prefix}-${local.suffix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  sku                 = "PerGB2018"
  retention_in_days   = var.log_retention_days
  tags                = local.tags
}

# One identity for the API, worker and migration job: reads Key Vault secrets and, when
# enabled, calls Azure OpenAI with Entra ID tokens (DefaultAzureCredential via AZURE_CLIENT_ID).
resource "azurerm_user_assigned_identity" "app" {
  name                = "id-${local.prefix}"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  tags                = local.tags
}
