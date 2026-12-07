# Offline checks (no Azure credentials): `terraform init -backend=false && terraform test`.
# The Azure provider is mocked; these tests verify variables, generated settings and guards,
# not that Azure accepts the resources.

mock_provider "azurerm" {
  mock_data "azurerm_client_config" {
    defaults = {
      tenant_id = "00000000-0000-0000-0000-000000000001"
      object_id = "00000000-0000-0000-0000-000000000002"
    }
  }
  mock_resource "azurerm_container_app_environment" {
    defaults = {
      id             = "/subscriptions/00000000-0000-0000-0000-000000000000/resourceGroups/rg-atlas365-production/providers/Microsoft.App/managedEnvironments/cae-atlas365-production"
      default_domain = "happy-sea-123.westeurope.azurecontainerapps.io"
    }
    override_during = plan
  }
}

override_resource {
  target          = random_string.suffix
  values          = { result = "x7k2q" }
  override_during = plan
}

variables {
  location            = "westeurope"
  deployer_ip_ranges  = ["203.0.113.10/32"]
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

run "production_defaults" {
  command = plan

  assert {
    condition     = local.image.api == "registry.gitlab.com/group/atlas365/api:abc1234"
    error_message = "Image names must be <repository>/<target>:<tag>."
  }
  assert {
    condition     = local.api_env.AUTH_MODE == "entra" && local.api_env.NODE_ENV == "production" && local.api_env.DATABASE_MIGRATE_ON_START == "false"
    error_message = "The API must run with Entra authentication in production mode."
  }
  assert {
    condition     = !contains(keys(local.api_env), "DATABASE_URL") && !contains(keys(local.api_env), "ATLAS_SECRETS_KEY") && !contains(keys(local.api_env), "REDIS_URL")
    error_message = "Secrets must come from Key Vault references, not plain environment values."
  }
  assert {
    condition     = local.web_url == "https://ca-atlas365-web.happy-sea-123.westeurope.azurecontainerapps.io"
    error_message = "WEB_ORIGINS must be the web app's address."
  }
  assert {
    condition     = local.api_internal_url == "https://ca-atlas365-api.internal.happy-sea-123.westeurope.azurecontainerapps.io"
    error_message = "The web front end must proxy to the API's internal address."
  }
  assert {
    condition     = azurerm_container_app.api.ingress[0].external_enabled == false
    error_message = "The API must not be exposed publicly."
  }
  assert {
    condition     = azurerm_postgresql_flexible_server.main.public_network_access_enabled == false && azurerm_managed_redis.main.public_network_access == "Disabled" && azurerm_storage_account.documents.public_network_access_enabled == false
    error_message = "Data services must only be reachable privately."
  }
  assert {
    condition     = azurerm_key_vault.main.network_acls[0].default_action == "Deny"
    error_message = "Key Vault must deny public access except the deployer ranges."
  }
  assert {
    condition     = length(azurerm_cognitive_account.openai) == 0 && !contains(keys(local.api_env), "AZURE_OPENAI_ENDPOINT")
    error_message = "Azure OpenAI is optional and off by default."
  }
}

run "openai_with_entra_only_and_unapproved_processing" {
  command = plan

  variables {
    create_openai = true
    openai_deployments = {
      chat       = { model_name = "chat-model", model_version = "1", chat = true }
      embeddings = { model_name = "text-embedding-3-large", model_version = "1" }
    }
  }

  assert {
    condition     = azurerm_cognitive_account.openai[0].local_auth_enabled == false && azurerm_cognitive_account.openai[0].public_network_access_enabled == false
    error_message = "Azure OpenAI must use Entra ID only and a private endpoint."
  }
  assert {
    condition     = local.api_env.AZURE_OPENAI_AUTH == "entra-id" && local.api_env.AZURE_OPENAI_DEPLOYMENT == "chat"
    error_message = "The chat deployment must be bootstrapped with Entra ID authentication."
  }
  assert {
    condition     = local.api_env.AZURE_OPENAI_DATA_PROCESSING_APPROVED == "false"
    error_message = "Data processing approval must stay off unless explicitly set."
  }
  assert {
    condition     = local.api_env.OUTBOUND_PRIVATE_HOST_ALLOWLIST == "atlas365-x7k2q-openai.openai.azure.com" && local.api_env.AZURE_OPENAI_ENDPOINT == "https://atlas365-x7k2q-openai.openai.azure.com"
    error_message = "Only the OpenAI host may resolve to a private address."
  }
}

run "openai_requires_one_chat_deployment" {
  command = plan

  variables {
    create_openai      = true
    openai_deployments = { embeddings = { model_name = "text-embedding-3-large", model_version = "1" } }
  }

  expect_failures = [var.openai_deployments]
}

run "rejects_invalid_names" {
  command = plan

  variables {
    name = "Atlas-365"
  }

  expect_failures = [var.name]
}
