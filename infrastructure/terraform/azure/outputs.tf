output "web_url" {
  description = "Address of the web front end (register it as a SPA redirect URI on the web app registration)."
  value       = local.web_url
}

output "resource_group" {
  value = azurerm_resource_group.main.name
}

output "migration_job" {
  description = "Run after each release, before the new API revision serves traffic: az containerapp job start -g <resource_group> -n <migration_job>."
  value       = azurerm_container_app_job.migrate.name
}

output "key_vault_name" {
  value = azurerm_key_vault.main.name
}

output "app_identity_client_id" {
  description = "Client ID of the managed identity used by the API, worker and migration job."
  value       = azurerm_user_assigned_identity.app.client_id
}

output "postgres_fqdn" {
  value = azurerm_postgresql_flexible_server.main.fqdn
}

output "openai_endpoint" {
  value = var.create_openai ? "https://${local.openai_host}" : null
}
