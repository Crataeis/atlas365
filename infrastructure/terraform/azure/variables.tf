variable "name" {
  description = "Short name used in resource names (lower-case letters and digits)."
  type        = string
  default     = "atlas365"
  validation {
    condition     = can(regex("^[a-z][a-z0-9]{2,11}$", var.name))
    error_message = "Use 3-12 lower-case letters or digits, starting with a letter."
  }
}

variable "environment" {
  description = "Deployment environment (ATLAS_ENVIRONMENT)."
  type        = string
  default     = "production"
  validation {
    condition     = contains(["development", "test", "staging", "production"], var.environment)
    error_message = "One of development, test, staging, production."
  }
}

variable "location" {
  description = "Azure region, e.g. westeurope."
  type        = string
}

variable "tags" {
  description = "Tags applied to every resource."
  type        = map(string)
  default     = {}
}

# --- Network -------------------------------------------------------------------------------

variable "address_space" {
  description = "Virtual network address space (/16 recommended; subnets are carved from it)."
  type        = string
  default     = "10.40.0.0/16"
}

variable "web_allowed_ip_ranges" {
  description = "CIDR ranges allowed to reach the web front end. Empty allows any address."
  type        = list(string)
  default     = []
}

variable "deployer_ip_ranges" {
  description = "Public CIDR ranges of the machine running Terraform; Key Vault only accepts these and the private endpoint."
  type        = list(string)
}

# --- Images --------------------------------------------------------------------------------

variable "image_repository" {
  description = "Registry path the CI pipeline pushes to, e.g. registry.gitlab.com/group/atlas365 (images: <repository>/api, /worker, /migrate, /web)."
  type        = string
}

variable "image_tag" {
  description = "Image tag to deploy (the CI pipeline tags images with the short commit SHA)."
  type        = string
}

variable "registry_server" {
  description = "Registry host name, e.g. registry.gitlab.com."
  type        = string
}

variable "registry_username" {
  description = "Registry user (a GitLab deploy token with read_registry)."
  type        = string
}

variable "registry_password" {
  description = "Registry password or deploy token. Write-only: never stored in the state."
  type        = string
  sensitive   = true
  ephemeral   = true
}

variable "registry_password_version" {
  description = "Increase to store a new registry password in Key Vault."
  type        = number
  default     = 1
}

# --- Entra ID ------------------------------------------------------------------------------

variable "entra_tenant_id" {
  description = "Directory (tenant) ID of the Entra app registrations (docs/development/entra-id.md)."
  type        = string
}

variable "entra_api_audience" {
  description = "Audience of access tokens for the API, e.g. api://<api-client-id>."
  type        = string
}

variable "entra_api_scope" {
  description = "Delegated scope the web client requests, e.g. api://<api-client-id>/access_as_user."
  type        = string
}

variable "entra_spa_client_id" {
  description = "Client ID of the web (SPA) app registration."
  type        = string
}

variable "public_url" {
  description = "Public URL of the web front end if a custom domain is bound outside Terraform. Empty uses the Container Apps address."
  type        = string
  default     = ""
}

# --- Data services ---------------------------------------------------------------------------

variable "postgres_sku" {
  description = "PostgreSQL Flexible Server SKU."
  type        = string
  default     = "GP_Standard_D2ds_v5"
}

variable "postgres_storage_mb" {
  description = "PostgreSQL storage size in MB."
  type        = number
  default     = 65536
}

variable "postgres_high_availability" {
  description = "Zone-redundant high availability for PostgreSQL."
  type        = bool
  default     = false
}

variable "postgres_backup_retention_days" {
  description = "Point-in-time restore window in days."
  type        = number
  default     = 14
}

variable "postgres_password_version" {
  description = "Increase to generate and apply a new PostgreSQL administrator password."
  type        = number
  default     = 1
}

variable "redis_sku" {
  description = "Azure Managed Redis SKU (queues and rate-limit counters only)."
  type        = string
  default     = "Balanced_B1"
}

variable "document_share_quota_gb" {
  description = "Quota of the Azure Files share that stores original documents."
  type        = number
  default     = 100
}

variable "log_retention_days" {
  description = "Log Analytics retention in days."
  type        = number
  default     = 90
}

# --- Azure OpenAI (optional) -----------------------------------------------------------------

variable "create_openai" {
  description = "Create an Azure OpenAI resource with Entra ID-only access for the application identity."
  type        = bool
  default     = false
}

variable "openai_location" {
  description = "Region for Azure OpenAI (model availability differs per region). Empty uses var.location."
  type        = string
  default     = ""
}

variable "openai_deployments" {
  description = "Model deployments. Exactly one should have chat = true (bootstrapped as the default provider). Embedding deployments must return 1536 dimensions (text-embedding-3-*)."
  type = map(object({
    model_name    = string
    model_version = string
    sku           = optional(string, "GlobalStandard")
    capacity      = optional(number, 50)
    chat          = optional(bool, false)
  }))
  default = {}
  validation {
    condition     = !var.create_openai || length([for d in values(var.openai_deployments) : d if d.chat]) == 1
    error_message = "With create_openai = true, exactly one deployment must have chat = true."
  }
}

variable "openai_data_processing_approved" {
  description = "Records that the organisation approved sending prompts and retrieved content to this Azure OpenAI resource (AZURE_OPENAI_DATA_PROCESSING_APPROVED). Leave false until approved."
  type        = bool
  default     = false
}

# --- Scale -----------------------------------------------------------------------------------

variable "api_replicas" {
  description = "Minimum and maximum API replicas."
  type        = object({ min = number, max = number })
  default     = { min = 2, max = 5 }
}

variable "log_level" {
  description = "Application log level."
  type        = string
  default     = "info"
}
