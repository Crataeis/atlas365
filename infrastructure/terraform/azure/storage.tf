# Azure Files share mounted at STORAGE_DIR (/data/storage) in the API and the worker. Holds the
# originals of uploaded documents, synchronised pages and framework imports.
# AZU-0057 (storage analytics logging) covers blob/queue/table logging; only Azure Files is used.
#trivy:ignore:AZU-0057
resource "azurerm_storage_account" "documents" {
  name                            = substr("st${var.name}${local.suffix}docs", 0, 24)
  location                        = azurerm_resource_group.main.location
  resource_group_name             = azurerm_resource_group.main.name
  account_kind                    = "StorageV2"
  account_tier                    = "Standard"
  account_replication_type        = "ZRS"
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false
  public_network_access_enabled   = false
  # Container Apps mounts SMB shares with the account key.
  shared_access_key_enabled         = true
  infrastructure_encryption_enabled = true

  # Reached only through the private endpoint.
  network_rules {
    default_action = "Deny"
    bypass         = ["AzureServices"]
  }

  share_properties {
    retention_policy {
      days = 14
    }
  }

  tags = local.tags

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_storage_share" "documents" {
  name               = "documents"
  storage_account_id = azurerm_storage_account.documents.id
  quota              = var.document_share_quota_gb
  enabled_protocol   = "SMB"
}

resource "azurerm_private_endpoint" "files" {
  name                = "pe-${local.prefix}-files"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  subnet_id           = azurerm_subnet.private_endpoints.id
  tags                = local.tags

  private_service_connection {
    name                           = "files"
    private_connection_resource_id = azurerm_storage_account.documents.id
    subresource_names              = ["file"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "files"
    private_dns_zone_ids = [azurerm_private_dns_zone.zones["files"].id]
  }
}
