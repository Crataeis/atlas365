# Original documents are stored in an OBS bucket (S3-compatible), so the server keeps no data and
# can be replaced freely. Atlas365 reaches OBS with the access key of a dedicated IAM user that has
# no IAM permissions of its own; the bucket policy grants it object read/write/delete on this
# bucket only.

resource "random_string" "bucket_suffix" {
  length  = 8
  special = false
  upper   = false
}

locals {
  storage_bucket = var.storage_bucket_name != "" ? var.storage_bucket_name : "${var.name}-documents-${random_string.bucket_suffix.result}"
  obs_endpoint   = var.obs_endpoint != "" ? var.obs_endpoint : "https://obs.${var.region}.otc.t-systems.com"

  # Terraform creates the storage user unless an existing user's access key is passed in.
  create_storage_user = var.storage_access_key_id == ""
  storage_user_id     = local.create_storage_user ? opentelekomcloud_identity_user_v3.storage[0].id : var.storage_user_id
  storage_domain_id   = local.create_storage_user ? opentelekomcloud_identity_user_v3.storage[0].domain_id : data.opentelekomcloud_identity_auth_scope_v3.current.project_domain_id
  storage_access_key  = local.create_storage_user ? opentelekomcloud_identity_credential_v3.storage[0].access : var.storage_access_key_id
  storage_secret_key  = local.create_storage_user ? opentelekomcloud_identity_credential_v3.storage[0].secret : var.storage_secret_access_key
}

data "opentelekomcloud_identity_auth_scope_v3" "current" {
  name = "current" # label only
}

resource "opentelekomcloud_obs_bucket" "documents" {
  bucket = local.storage_bucket
  acl    = "private"

  # Deleted or overwritten documents stay recoverable as noncurrent versions for
  # storage_version_retention_days, then they are removed for good.
  versioning = true

  server_side_encryption {
    algorithm  = "kms"
    kms_key_id = var.storage_kms_key_id != "" ? var.storage_kms_key_id : null
  }

  lifecycle_rule {
    name    = "expire-noncurrent-versions"
    enabled = true

    noncurrent_version_expiration {
      days = var.storage_version_retention_days
    }

    abort_incomplete_multipart_upload {
      days = 7
    }
  }

  tags = local.tags

  lifecycle {
    prevent_destroy = true
  }
}

# Requires the Security Administrator role for the account running Terraform. Without it, create
# the user yourself and pass storage_user_id, storage_access_key_id and storage_secret_access_key.
resource "opentelekomcloud_identity_user_v3" "storage" {
  count       = local.create_storage_user ? 1 : 0
  name        = "${var.name}-storage"
  description = "Atlas365 document storage (programmatic access to the documents bucket only)"
  access_type = "programmatic"
  enabled     = true
}

resource "opentelekomcloud_identity_credential_v3" "storage" {
  count       = local.create_storage_user ? 1 : 0
  user_id     = opentelekomcloud_identity_user_v3.storage[0].id
  description = "Atlas365 document storage"
}

resource "opentelekomcloud_obs_bucket_policy" "documents" {
  bucket = opentelekomcloud_obs_bucket.documents.bucket
  # OBS policy format (not the S3 one): principals are domain/<account id>:user/<user id>.
  policy = jsonencode({
    Statement = [{
      Sid       = "AtlasDocumentObjects"
      Effect    = "Allow"
      Principal = { ID = ["domain/${local.storage_domain_id}:user/${local.storage_user_id}"] }
      Action    = ["GetObject", "PutObject", "DeleteObject"]
      Resource  = ["${opentelekomcloud_obs_bucket.documents.bucket}/*"]
    }]
  })
}
