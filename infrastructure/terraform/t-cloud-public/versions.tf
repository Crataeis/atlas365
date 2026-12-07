terraform {
  # Cross-variable validation needs Terraform 1.9+.
  required_version = ">= 1.9.0"

  required_providers {
    opentelekomcloud = {
      source  = "opentelekomcloud/opentelekomcloud"
      version = "~> 1.37"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }

  # Remote state in an OBS bucket (S3-compatible); configure with -backend-config (see README).
  # The state contains the database and Redis passwords, the secrets encryption key, the registry
  # password and the TLS private key: keep the bucket private, encrypted and access-restricted.
  backend "s3" {}
}

# Credentials come from the environment (OS_ACCESS_KEY / OS_SECRET_KEY, or OS_USERNAME /
# OS_PASSWORD / OS_DOMAIN_NAME), never from this configuration.
provider "opentelekomcloud" {
  auth_url    = var.auth_url
  region      = var.region
  tenant_name = var.project_name
}
