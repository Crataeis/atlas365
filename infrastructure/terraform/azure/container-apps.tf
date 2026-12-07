resource "azurerm_container_app_environment" "main" {
  name                           = "cae-${local.prefix}"
  location                       = azurerm_resource_group.main.location
  resource_group_name            = azurerm_resource_group.main.name
  infrastructure_subnet_id       = azurerm_subnet.apps.id
  internal_load_balancer_enabled = false
  mutual_tls_enabled             = true # encrypts traffic between the apps
  logs_destination               = "log-analytics"
  log_analytics_workspace_id     = azurerm_log_analytics_workspace.main.id
  zone_redundancy_enabled        = true

  workload_profile {
    name                  = "Consumption"
    workload_profile_type = "Consumption"
  }

  tags = local.tags
}

resource "azurerm_container_app_environment_storage" "documents" {
  name                         = "documents"
  container_app_environment_id = azurerm_container_app_environment.main.id
  account_name                 = azurerm_storage_account.documents.name
  share_name                   = azurerm_storage_share.documents.name
  access_key                   = azurerm_storage_account.documents.primary_access_key
  access_mode                  = "ReadWrite"
  depends_on                   = [azurerm_private_endpoint.files]
}

locals {
  image = { for t in ["api", "worker", "migrate", "web"] : t => "${trimsuffix(var.image_repository, "/")}/${t}:${var.image_tag}" }

  # Key Vault references resolved by Container Apps with the application identity.
  kv_secrets = {
    "database-url"      = azurerm_key_vault_secret.database_url.versionless_id
    "redis-url"         = azurerm_key_vault_secret.redis_url.versionless_id
    "atlas-secrets-key" = azurerm_key_vault_secret.secrets_key.versionless_id
    "registry-password" = azurerm_key_vault_secret.registry_password.versionless_id
  }

  # Non-secret settings shared by the API, worker and migration job.
  common_env = merge(
    {
      NODE_ENV              = "production"
      ATLAS_ENVIRONMENT     = var.environment
      LOG_LEVEL             = var.log_level
      DATABASE_DRIVER       = "postgres"
      DATABASE_SSL          = "true"
      STORAGE_DIR           = "/data/storage"
      AZURE_CLIENT_ID       = azurerm_user_assigned_identity.app.client_id
      MS_LEARN_MCP_ENDPOINT = "https://learn.microsoft.com/api/mcp"
    },
    var.create_openai ? {
      AZURE_OPENAI_ENDPOINT                 = "https://${local.openai_host}"
      AZURE_OPENAI_AUTH                     = "entra-id"
      AZURE_OPENAI_DEPLOYMENT               = local.openai_chat_deployments[0]
      AZURE_OPENAI_DATA_PROCESSING_APPROVED = tostring(var.openai_data_processing_approved)
      # The private endpoint resolves to a private address; allow it past the outbound guard.
      OUTBOUND_PRIVATE_HOST_ALLOWLIST = local.openai_host
    } : {},
  )

  api_env = merge(local.common_env, {
    API_PORT                  = "3000"
    AUTH_MODE                 = "entra"
    ENTRA_TENANT_ID           = var.entra_tenant_id
    ENTRA_API_AUDIENCE        = var.entra_api_audience
    ENTRA_API_SCOPE           = var.entra_api_scope
    ENTRA_SPA_CLIENT_ID       = var.entra_spa_client_id
    WEB_ORIGINS               = local.web_url
    DATABASE_MIGRATE_ON_START = "false"
    # Client → web ingress → web nginx → API ingress → API.
    TRUST_PROXY = "3"
  })

  api_secret_env     = { DATABASE_URL = "database-url", REDIS_URL = "redis-url", ATLAS_SECRETS_KEY = "atlas-secrets-key" }
  worker_secret_env  = local.api_secret_env
  migrate_secret_env = { DATABASE_URL = "database-url" }
}

# --- API (internal ingress only; reached through the web front end) ----------------------

resource "azurerm_container_app" "api" {
  name                         = local.api_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  tags                         = local.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server               = var.registry_server
    username             = var.registry_username
    password_secret_name = "registry-password"
  }

  dynamic "secret" {
    for_each = local.kv_secrets
    content {
      name                = secret.key
      key_vault_secret_id = secret.value
      identity            = azurerm_user_assigned_identity.app.id
    }
  }

  ingress {
    external_enabled           = false
    target_port                = 3000
    transport                  = "http"
    allow_insecure_connections = false
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = var.api_replicas.min
    max_replicas = var.api_replicas.max

    container {
      name   = "api"
      image  = local.image.api
      cpu    = 0.5
      memory = "1Gi"

      dynamic "env" {
        for_each = local.api_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = local.api_secret_env
        content {
          name        = env.key
          secret_name = env.value
        }
      }

      startup_probe {
        transport               = "HTTP"
        port                    = 3000
        path                    = "/api/health/live"
        interval_seconds        = 5
        failure_count_threshold = 24
      }
      liveness_probe {
        transport = "HTTP"
        port      = 3000
        path      = "/api/health/live"
      }
      readiness_probe {
        transport = "HTTP"
        port      = 3000
        path      = "/api/health/ready"
      }

      volume_mounts {
        name = "documents"
        path = "/data/storage"
      }
    }

    volume {
      name         = "documents"
      storage_type = "AzureFile"
      storage_name = azurerm_container_app_environment_storage.documents.name
    }

    http_scale_rule {
      name                = "http"
      concurrent_requests = "50"
    }
  }

  depends_on = [time_sleep.rbac_propagation]
}

# --- Worker (no ingress; scheduled jobs and document ingestion) ----------------------------

resource "azurerm_container_app" "worker" {
  name                         = "ca-${var.name}-worker"
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  tags                         = local.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server               = var.registry_server
    username             = var.registry_username
    password_secret_name = "registry-password"
  }

  dynamic "secret" {
    for_each = local.kv_secrets
    content {
      name                = secret.key
      key_vault_secret_id = secret.value
      identity            = azurerm_user_assigned_identity.app.id
    }
  }

  template {
    min_replicas = 1
    max_replicas = 1

    container {
      name   = "worker"
      image  = local.image.worker
      cpu    = 0.5
      memory = "1Gi"

      dynamic "env" {
        for_each = local.common_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = local.worker_secret_env
        content {
          name        = env.key
          secret_name = env.value
        }
      }

      volume_mounts {
        name = "documents"
        path = "/data/storage"
      }
    }

    volume {
      name         = "documents"
      storage_type = "AzureFile"
      storage_name = azurerm_container_app_environment_storage.documents.name
    }
  }

  depends_on = [time_sleep.rbac_propagation]
}

# --- Web front end (public ingress; serves the SPA and proxies /api to the API) -------------

resource "azurerm_container_app" "web" {
  name                         = local.web_app_name
  container_app_environment_id = azurerm_container_app_environment.main.id
  resource_group_name          = azurerm_resource_group.main.name
  revision_mode                = "Single"
  workload_profile_name        = "Consumption"
  tags                         = local.tags

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server               = var.registry_server
    username             = var.registry_username
    password_secret_name = "registry-password"
  }

  secret {
    name                = "registry-password"
    key_vault_secret_id = azurerm_key_vault_secret.registry_password.versionless_id
    identity            = azurerm_user_assigned_identity.app.id
  }

  ingress {
    external_enabled           = true
    target_port                = 8080
    transport                  = "http"
    allow_insecure_connections = false
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }

    dynamic "ip_security_restriction" {
      for_each = var.web_allowed_ip_ranges
      content {
        name             = "allow-${ip_security_restriction.key}"
        action           = "Allow"
        ip_address_range = ip_security_restriction.value
      }
    }
  }

  template {
    min_replicas = 1
    max_replicas = 3

    container {
      name   = "web"
      image  = local.image.web
      cpu    = 0.25
      memory = "0.5Gi"

      env {
        name  = "ATLAS_API_UPSTREAM"
        value = local.api_internal_url
      }

      liveness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/"
      }
      readiness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/"
      }
    }
  }

  depends_on = [azurerm_container_app.api]
}

# --- Database migrations (run once per release: az containerapp job start) ----------------

resource "azurerm_container_app_job" "migrate" {
  name                         = "caj-${var.name}-migrate"
  location                     = azurerm_resource_group.main.location
  resource_group_name          = azurerm_resource_group.main.name
  container_app_environment_id = azurerm_container_app_environment.main.id
  workload_profile_name        = "Consumption"
  replica_timeout_in_seconds   = 1800
  replica_retry_limit          = 1
  tags                         = local.tags

  manual_trigger_config {
    parallelism              = 1
    replica_completion_count = 1
  }

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.app.id]
  }

  registry {
    server               = var.registry_server
    username             = var.registry_username
    password_secret_name = "registry-password"
  }

  secret {
    name                = "database-url"
    key_vault_secret_id = azurerm_key_vault_secret.database_url.versionless_id
    identity            = azurerm_user_assigned_identity.app.id
  }
  secret {
    name                = "registry-password"
    key_vault_secret_id = azurerm_key_vault_secret.registry_password.versionless_id
    identity            = azurerm_user_assigned_identity.app.id
  }

  template {
    container {
      name   = "migrate"
      image  = local.image.migrate
      cpu    = 0.5
      memory = "1Gi"

      dynamic "env" {
        for_each = { NODE_ENV = "production", DATABASE_DRIVER = "postgres", DATABASE_SSL = "true" }
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = local.migrate_secret_env
        content {
          name        = env.key
          secret_name = env.value
        }
      }
    }
  }

  depends_on = [time_sleep.rbac_propagation, azurerm_postgresql_flexible_server_configuration.extensions]
}
