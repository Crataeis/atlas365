# One Ubuntu server runs the four containers (migrate, api, worker, web) with Docker Compose.
# It has no public IP unless ssh_allowed_cidrs is set; users reach it only through the load
# balancer. Releases replace the server (image_tag change); it keeps no data: documents are in
# OBS (storage.tf), everything else in the database.

data "opentelekomcloud_images_image_v2" "ubuntu" {
  name_regex  = var.server_image_regex
  visibility  = "public"
  most_recent = true
}

resource "opentelekomcloud_compute_keypair_v2" "admin" {
  name       = "kp-${var.name}"
  public_key = var.ssh_public_key
}

locals {
  app_env = {
    NODE_ENV            = "production"
    ATLAS_ENVIRONMENT   = "production"
    LOG_LEVEL           = var.log_level
    AUTH_MODE           = "entra"
    ENTRA_TENANT_ID     = var.entra_tenant_id
    ENTRA_API_AUDIENCE  = var.entra_api_audience
    ENTRA_API_SCOPE     = var.entra_api_scope
    ENTRA_SPA_CLIENT_ID = var.entra_spa_client_id
    WEB_ORIGINS         = local.public_url
    # Client → load balancer → web container (nginx) → API.
    TRUST_PROXY               = "2"
    DATABASE_DRIVER           = "postgres"
    DATABASE_URL              = local.database_url
    DATABASE_SSL              = "true"
    DATABASE_SSL_CA_FILE      = "/etc/atlas365/postgres-ca.pem"
    DATABASE_MIGRATE_ON_START = "false"
    REDIS_URL                 = local.redis_url
    REDIS_TLS_CA_FILE         = "/etc/atlas365/redis-ca.pem"
    ATLAS_SECRETS_KEY         = local.secrets_key
    STORAGE_DRIVER            = "s3"
    S3_BUCKET                 = opentelekomcloud_obs_bucket.documents.bucket
    S3_REGION                 = var.region
    S3_ENDPOINT               = local.obs_endpoint
    AWS_ACCESS_KEY_ID         = local.storage_access_key
    AWS_SECRET_ACCESS_KEY     = local.storage_secret_key
    # The server has no AWS instance metadata; stops the AWS SDK from probing for it.
    AWS_EC2_METADATA_DISABLED = "true"
    MS_LEARN_MCP_ENDPOINT     = "https://learn.microsoft.com/api/mcp"
  }

}

module "server_config" {
  source            = "./modules/server-config"
  env               = local.app_env
  images            = local.image
  postgres_ca       = var.postgres_ca_certificate
  redis_ca          = data.opentelekomcloud_dcs_certificate_v2.redis.certificate
  registry_server   = var.registry_server
  registry_username = var.registry_username
  registry_password = var.registry_password
}

resource "opentelekomcloud_compute_instance_v2" "app" {
  count               = var.deploy_app ? 1 : 0
  name                = "ecs-${var.name}"
  flavor_name         = var.server_flavor
  key_pair            = opentelekomcloud_compute_keypair_v2.admin.name
  availability_zone   = var.availability_zones[0]
  security_groups     = [opentelekomcloud_networking_secgroup_v2.app.name]
  user_data           = module.server_config.cloud_init
  stop_before_destroy = true

  network {
    uuid = opentelekomcloud_vpc_subnet_v1.app.id
  }

  block_device {
    uuid                  = data.opentelekomcloud_images_image_v2.ubuntu.id
    source_type           = "image"
    destination_type      = "volume"
    volume_type           = "SSD"
    volume_size           = var.system_disk_gb
    boot_index            = 0
    delete_on_termination = true
  }

  tags = local.tags

  depends_on = [
    opentelekomcloud_nat_snat_rule_v2.app,
    opentelekomcloud_rds_postgres_extension_v3.vector,
    opentelekomcloud_obs_bucket_policy.documents,
  ]
}

# Optional public IP for SSH administration (only when ssh_allowed_cidrs is set).
resource "opentelekomcloud_vpc_eip_v1" "ssh" {
  count = var.deploy_app && length(var.ssh_allowed_cidrs) > 0 ? 1 : 0
  publicip {
    type    = "5_bgp"
    port_id = opentelekomcloud_compute_instance_v2.app[0].network[0].port
  }
  bandwidth {
    name        = "bw-${var.name}-ssh"
    size        = 5
    share_type  = "PER"
    charge_mode = "traffic"
  }
  tags = local.tags
}
