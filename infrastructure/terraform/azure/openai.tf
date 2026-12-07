# Optional Azure OpenAI resource: Entra ID authentication only (no API keys), reachable only
# through a private endpoint. The API bootstraps it as the default chat provider on first start;
# the embedding deployment is selected in Settings → Application settings.
locals {
  openai_chat_deployments = [for k, d in var.openai_deployments : k if d.chat]
  openai_host             = var.create_openai ? "${var.name}-${local.suffix}-openai.openai.azure.com" : ""
}

resource "azurerm_cognitive_account" "openai" {
  count                         = var.create_openai ? 1 : 0
  name                          = "oai-${local.prefix}-${local.suffix}"
  location                      = var.openai_location != "" ? var.openai_location : azurerm_resource_group.main.location
  resource_group_name           = azurerm_resource_group.main.name
  kind                          = "OpenAI"
  sku_name                      = "S0"
  custom_subdomain_name         = "${var.name}-${local.suffix}-openai"
  local_auth_enabled            = false
  public_network_access_enabled = false
  tags                          = local.tags
}

resource "azurerm_cognitive_deployment" "openai" {
  for_each             = var.create_openai ? var.openai_deployments : {}
  name                 = each.key
  cognitive_account_id = azurerm_cognitive_account.openai[0].id

  model {
    format  = "OpenAI"
    name    = each.value.model_name
    version = each.value.model_version
  }

  sku {
    name     = each.value.sku
    capacity = each.value.capacity
  }
}

resource "azurerm_role_assignment" "app_openai_user" {
  count                = var.create_openai ? 1 : 0
  scope                = azurerm_cognitive_account.openai[0].id
  role_definition_name = "Cognitive Services OpenAI User"
  principal_id         = azurerm_user_assigned_identity.app.principal_id
  principal_type       = "ServicePrincipal"
}

resource "azurerm_private_endpoint" "openai" {
  count               = var.create_openai ? 1 : 0
  name                = "pe-${local.prefix}-openai"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  subnet_id           = azurerm_subnet.private_endpoints.id
  tags                = local.tags

  private_service_connection {
    name                           = "openai"
    private_connection_resource_id = azurerm_cognitive_account.openai[0].id
    subresource_names              = ["account"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "openai"
    private_dns_zone_ids = [azurerm_private_dns_zone.zones["openai"].id]
  }
}
