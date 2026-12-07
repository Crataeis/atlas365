# --- RDS for PostgreSQL ------------------------------------------------------------------------

resource "opentelekomcloud_rds_instance_v3" "postgres" {
  name              = "rds-${var.name}"
  availability_zone = var.postgres_high_availability ? var.availability_zones : [var.availability_zones[0]]
  flavor            = var.postgres_flavor
  vpc_id            = opentelekomcloud_vpc_v1.main.id
  subnet_id         = opentelekomcloud_vpc_subnet_v1.data.id
  security_group_id = opentelekomcloud_networking_secgroup_v2.db.id
  ssl_enable        = true

  ha_replication_mode = var.postgres_high_availability ? "async" : null

  db {
    type     = "PostgreSQL"
    version  = var.postgres_version
    password = random_password.postgres.result
    port     = 5432
  }

  volume {
    type = "COMMON"
    size = var.postgres_volume_gb
  }

  backup_strategy {
    start_time = "01:00-02:00"
    keep_days  = var.postgres_backup_days
  }

  tags = local.tags

  lifecycle {
    prevent_destroy = true
  }
}

# pgvector, installed through the platform (the application user cannot create extensions).
# The provider has no resource for databases or users, so Atlas365 uses the instance's default
# `postgres` database; the migrations' CREATE EXTENSION IF NOT EXISTS is then a no-op.
resource "opentelekomcloud_rds_postgres_extension_v3" "vector" {
  instance_id    = opentelekomcloud_rds_instance_v3.postgres.id
  database_name  = "postgres"
  extension_name = "vector"
}

# --- DCS for Redis (queues and rate-limit counters) ------------------------------------------

resource "opentelekomcloud_dcs_instance_v2" "redis" {
  name               = "dcs-${var.name}"
  engine             = "Redis"
  engine_version     = var.redis_version
  flavor             = var.redis_flavor
  capacity           = var.redis_capacity_gb
  availability_zones = var.availability_zones
  vpc_id             = opentelekomcloud_vpc_v1.main.id
  subnet_id          = opentelekomcloud_vpc_subnet_v1.data.id
  password           = random_password.redis.result
  port               = 6379
  ssl_enable         = true

  # Only the application subnet may connect.
  enable_whitelist = true
  whitelist {
    group_name = "atlas365-app"
    ip_list    = [local.app_subnet_cidr]
  }

  # BullMQ requires maxmemory-policy = noeviction. The parameter is set in the console (Parameters
  # tab) after creation because its platform parameter ID could not be confirmed; see README.

  backup_policy {
    backup_type = "auto"
    save_days   = 3
    period_type = "weekly"
    backup_at   = [1, 2, 3, 4, 5, 6, 7]
    begin_at    = "02:00-03:00"
  }

  tags = local.tags
}

# CA certificate of the Redis TLS endpoint, passed to the application.
data "opentelekomcloud_dcs_certificate_v2" "redis" {
  instance_id = opentelekomcloud_dcs_instance_v2.redis.id
}

locals {
  # Prefer the private DNS name (matches the server certificate); fall back to the private IP.
  postgres_host = coalesce(
    try(opentelekomcloud_rds_instance_v3.postgres.private_fqdn, ""),
    try(opentelekomcloud_rds_instance_v3.postgres.private_ips[0], ""),
  )
  postgres_user = "root"
  database_url  = "postgres://${local.postgres_user}:${random_password.postgres.result}@${local.postgres_host}:5432/postgres"
  redis_url     = "rediss://:${random_password.redis.result}@${opentelekomcloud_dcs_instance_v2.redis.domain_name}:6379"
}
