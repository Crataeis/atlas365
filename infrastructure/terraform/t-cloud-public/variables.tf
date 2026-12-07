# --- Account and region ------------------------------------------------------------------------

variable "auth_url" {
  description = "IAM endpoint of the region."
  type        = string
  default     = "https://iam.eu-de.otc.t-systems.com/v3"
}

variable "region" {
  description = "Region, e.g. eu-de or eu-nl."
  type        = string
  default     = "eu-de"
}

variable "project_name" {
  description = "Project (tenant) name, usually the region name or a sub-project such as eu-de_atlas365."
  type        = string
}

variable "availability_zones" {
  description = "Two availability zones of the region (the second hosts the database standby when HA is enabled)."
  type        = list(string)
  default     = ["eu-de-01", "eu-de-02"]
  validation {
    condition     = length(var.availability_zones) == 2
    error_message = "Provide exactly two availability zones."
  }
}

variable "name" {
  description = "Short name used in resource names (lower-case letters, digits and hyphens)."
  type        = string
  default     = "atlas365"
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,20}$", var.name))
    error_message = "Use 3-21 lower-case letters, digits or hyphens, starting with a letter."
  }
}

variable "tags" {
  description = "Tags applied to resources that support them."
  type        = map(string)
  default     = {}
}

# --- Stages ------------------------------------------------------------------------------------

variable "deploy_app" {
  description = "Stage 2: create the application server. Stage 1 (false) creates network, database, Redis and load balancer, so the database CA certificate can be downloaded first."
  type        = bool
  default     = false
}

# --- Network -----------------------------------------------------------------------------------

variable "vpc_cidr" {
  description = "VPC address range."
  type        = string
  default     = "10.50.0.0/16"
}

variable "ssh_allowed_cidrs" {
  description = "Public CIDR ranges allowed to SSH to the server. Empty (default): the server gets no public IP; use the console's remote login."
  type        = list(string)
  default     = []
}

variable "ssh_public_key" {
  description = "Public SSH key for the 'ubuntu' user."
  type        = string
}

variable "bandwidth_mbit" {
  description = "Bandwidth of the load balancer's public IP (Mbit/s)."
  type        = number
  default     = 50
}

variable "allowed_client_cidrs" {
  description = "CIDR ranges allowed to reach the web front end. Empty allows any address."
  type        = list(string)
  default     = []
}

# --- Public address and TLS ------------------------------------------------------------------

variable "domain_name" {
  description = "Host name users open, e.g. atlas365.example.nl (point its DNS A record at the load balancer IP output)."
  type        = string
}

variable "tls_certificate" {
  description = "PEM certificate chain for domain_name (server certificate first)."
  type        = string
}

variable "tls_private_key" {
  description = "PEM private key for tls_certificate."
  type        = string
  sensitive   = true
}

# --- Server ------------------------------------------------------------------------------------

variable "server_flavor" {
  description = "Server flavor (vCPU/RAM)."
  type        = string
  default     = "s3.large.4"
}

variable "server_image_regex" {
  description = "Regular expression selecting the public Ubuntu image (newest match is used)."
  type        = string
  default     = "^Standard_Ubuntu_24\\.04"
}

variable "system_disk_gb" {
  description = "System disk size."
  type        = number
  default     = 40
}

# --- Document storage (OBS) --------------------------------------------------------------------

variable "storage_bucket_name" {
  description = "OBS bucket for original documents (globally unique). Empty generates <name>-documents-<random>."
  type        = string
  default     = ""
  validation {
    condition     = var.storage_bucket_name == "" || can(regex("^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$", var.storage_bucket_name))
    error_message = "Use 3-63 lower-case letters, digits and hyphens (no periods: they break TLS for virtual-hosted bucket addresses)."
  }
}

variable "obs_endpoint" {
  description = "OBS endpoint. Empty uses https://obs.<region>.otc.t-systems.com (set it for regions with another domain)."
  type        = string
  default     = ""
  validation {
    condition     = var.obs_endpoint == "" || startswith(var.obs_endpoint, "https://")
    error_message = "obs_endpoint must be an https URL."
  }
}

variable "storage_kms_key_id" {
  description = "KMS key for bucket encryption. Empty uses the default OBS key (obs/default)."
  type        = string
  default     = ""
}

variable "storage_version_retention_days" {
  description = "Days a deleted or replaced document stays recoverable (noncurrent object versions)."
  type        = number
  default     = 30
  validation {
    condition     = var.storage_version_retention_days >= 1 && var.storage_version_retention_days <= 3650
    error_message = "Use 1-3650 days."
  }
}

variable "storage_user_id" {
  description = "Existing IAM user for document storage (only with storage_access_key_id). Empty: Terraform creates the user, which needs the Security Administrator role."
  type        = string
  default     = ""
}

variable "storage_access_key_id" {
  description = "Access key of the existing storage user (pass as TF_VAR_storage_access_key_id)."
  type        = string
  default     = ""
  sensitive   = true
}

variable "storage_secret_access_key" {
  description = "Secret key of the existing storage user (pass as TF_VAR_storage_secret_access_key)."
  type        = string
  default     = ""
  sensitive   = true
  validation {
    condition     = (var.storage_access_key_id == "") == (var.storage_secret_access_key == "") && (var.storage_access_key_id == "") == (var.storage_user_id == "")
    error_message = "Set storage_user_id, storage_access_key_id and storage_secret_access_key together, or none of them."
  }
}

# --- Images ------------------------------------------------------------------------------------

variable "image_repository" {
  description = "Registry path the CI pipeline pushes to, e.g. registry.gitlab.com/group/atlas365 (images: <repository>/api, /worker, /migrate, /web)."
  type        = string
}

variable "image_tag" {
  description = "Image tag to deploy (the CI pipeline tags images with the short commit SHA). Changing it replaces the server."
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
  description = "Registry password or deploy token."
  type        = string
  sensitive   = true
}

# --- Entra ID ----------------------------------------------------------------------------------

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

# --- Database and Redis ----------------------------------------------------------------------

variable "postgres_version" {
  description = "RDS for PostgreSQL major version (12 or later supports pgvector)."
  type        = string
  default     = "16"
}

variable "postgres_flavor" {
  description = "RDS flavor. Use a flavor ending in .ha together with postgres_high_availability = true."
  type        = string
  default     = "rds.pg.n1.large.2"
}

variable "postgres_high_availability" {
  description = "Primary/standby database across the two availability zones."
  type        = bool
  default     = false
}

variable "postgres_volume_gb" {
  description = "Database storage size."
  type        = number
  default     = 40
}

variable "postgres_backup_days" {
  description = "Automated backup retention in days."
  type        = number
  default     = 7
}

variable "postgres_ca_certificate" {
  description = "PEM CA certificate of the RDS instance (console: instance → Download SSL certificate). Required for stage 2; connections are always verified."
  type        = string
  default     = ""
  validation {
    condition     = !var.deploy_app || can(regex("-----BEGIN CERTIFICATE-----", var.postgres_ca_certificate))
    error_message = "deploy_app = true requires postgres_ca_certificate (PEM) from the RDS console."
  }
}

variable "redis_flavor" {
  description = "DCS for Redis flavor (master/standby recommended)."
  type        = string
  default     = "redis.ha.xu1.large.r2.1"
}

variable "redis_capacity_gb" {
  description = "Redis capacity in GB (must match the flavor)."
  type        = number
  default     = 1
}

variable "redis_version" {
  description = "Redis engine version (6.0 or later for TLS)."
  type        = string
  default     = "6.0"
}

# --- Application -------------------------------------------------------------------------------

variable "log_level" {
  description = "Application log level."
  type        = string
  default     = "info"
}

variable "dns_servers" {
  description = "Private DNS servers of the region (needed to resolve the private database and Redis names). Defaults are eu-de."
  type        = list(string)
  default     = ["100.125.4.25", "100.125.129.199"]
}

variable "lb_l7_flavor" {
  description = "Load balancer layer-7 flavor name."
  type        = string
  default     = "L7_flavor.elb.s1.small"
}

variable "atlas_secrets_key" {
  description = "Set after rotating the secrets encryption key (base64, 32 bytes). Empty uses the key Terraform generated at creation."
  type        = string
  default     = ""
  sensitive   = true
  validation {
    condition     = var.atlas_secrets_key == "" || length(try(base64decode(var.atlas_secrets_key), "")) == 32
    error_message = "atlas_secrets_key must be a base64-encoded 32-byte key."
  }
}
