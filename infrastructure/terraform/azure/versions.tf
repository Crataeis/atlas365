terraform {
  # Write-only arguments and ephemeral resources keep generated passwords and the secrets
  # encryption key out of the Terraform state (Terraform 1.11+).
  required_version = ">= 1.11.0"

  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.81"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
    time = {
      source  = "hashicorp/time"
      version = "~> 0.13"
    }
  }

  # Remote state in an Azure Storage account (configure with -backend-config, see README).
  # The state still contains the Redis access key and the storage account key: restrict access.
  backend "azurerm" {}
}

provider "azurerm" {
  features {
    key_vault {
      purge_soft_delete_on_destroy = false
    }
    resource_group {
      prevent_deletion_if_contains_resources = true
    }
  }
  storage_use_azuread = true
}
