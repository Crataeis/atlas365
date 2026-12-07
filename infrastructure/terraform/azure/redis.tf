# Azure Managed Redis for BullMQ queues and shared rate-limit counters. Not clustered, so the
# standard (non-cluster) Redis clients used by the API and worker work unchanged.
resource "azurerm_managed_redis" "main" {
  name                      = "redis-${local.prefix}-${local.suffix}"
  location                  = azurerm_resource_group.main.location
  resource_group_name       = azurerm_resource_group.main.name
  sku_name                  = var.redis_sku
  high_availability_enabled = true
  public_network_access     = "Disabled"

  default_database {
    client_protocol                    = "Encrypted"
    clustering_policy                  = "NoCluster"
    eviction_policy                    = "NoEviction" # BullMQ requires keys not to be evicted
    access_keys_authentication_enabled = true
  }

  tags = local.tags
}

resource "azurerm_private_endpoint" "redis" {
  name                = "pe-${local.prefix}-redis"
  location            = azurerm_resource_group.main.location
  resource_group_name = azurerm_resource_group.main.name
  subnet_id           = azurerm_subnet.private_endpoints.id
  tags                = local.tags

  private_service_connection {
    name                           = "redis"
    private_connection_resource_id = azurerm_managed_redis.main.id
    subresource_names              = ["redisEnterprise"]
    is_manual_connection           = false
  }

  private_dns_zone_group {
    name                 = "redis"
    private_dns_zone_ids = [azurerm_private_dns_zone.zones["redis"].id]
  }
}
