locals {
  app_subnet_cidr  = cidrsubnet(var.vpc_cidr, 8, 1)
  data_subnet_cidr = cidrsubnet(var.vpc_cidr, 8, 2)
}

resource "opentelekomcloud_vpc_v1" "main" {
  name = "vpc-${var.name}"
  cidr = var.vpc_cidr
  tags = local.tags
}

# Application server and load balancer.
resource "opentelekomcloud_vpc_subnet_v1" "app" {
  name              = "subnet-${var.name}-app"
  vpc_id            = opentelekomcloud_vpc_v1.main.id
  cidr              = local.app_subnet_cidr
  gateway_ip        = cidrhost(local.app_subnet_cidr, 1)
  availability_zone = var.availability_zones[0]
  dns_list          = var.dns_servers
  tags              = local.tags
}

# Managed PostgreSQL and Redis (no public addresses).
resource "opentelekomcloud_vpc_subnet_v1" "data" {
  name       = "subnet-${var.name}-data"
  vpc_id     = opentelekomcloud_vpc_v1.main.id
  cidr       = local.data_subnet_cidr
  gateway_ip = cidrhost(local.data_subnet_cidr, 1)
  dns_list   = var.dns_servers
  tags       = local.tags
}

# --- Outbound internet (registry, Microsoft Learn, update feeds, AI provider) --------------

resource "opentelekomcloud_nat_gateway_v2" "main" {
  name                = "nat-${var.name}"
  spec                = "1"
  router_id           = opentelekomcloud_vpc_v1.main.id
  internal_network_id = opentelekomcloud_vpc_subnet_v1.app.id
}

resource "opentelekomcloud_vpc_eip_v1" "nat" {
  publicip {
    type = "5_bgp"
  }
  bandwidth {
    name        = "bw-${var.name}-nat"
    size        = 20
    share_type  = "PER"
    charge_mode = "traffic"
  }
  tags = local.tags
}

resource "opentelekomcloud_nat_snat_rule_v2" "app" {
  nat_gateway_id = opentelekomcloud_nat_gateway_v2.main.id
  network_id     = opentelekomcloud_vpc_subnet_v1.app.id
  floating_ip_id = opentelekomcloud_vpc_eip_v1.nat.id
}

# --- Security groups ---------------------------------------------------------------------------

resource "opentelekomcloud_networking_secgroup_v2" "app" {
  name        = "sg-${var.name}-app"
  description = "Atlas365 application server"
}

# The dedicated load balancer forwards from addresses in the app subnet.
resource "opentelekomcloud_networking_secgroup_rule_v2" "app_web_from_lb" {
  security_group_id = opentelekomcloud_networking_secgroup_v2.app.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = 8080
  port_range_max    = 8080
  remote_ip_prefix  = local.app_subnet_cidr
}

resource "opentelekomcloud_networking_secgroup_rule_v2" "app_ssh" {
  for_each          = toset(var.ssh_allowed_cidrs)
  security_group_id = opentelekomcloud_networking_secgroup_v2.app.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = 22
  port_range_max    = 22
  remote_ip_prefix  = each.value
}

resource "opentelekomcloud_networking_secgroup_v2" "db" {
  name        = "sg-${var.name}-db"
  description = "Atlas365 PostgreSQL: only the application server"
}

resource "opentelekomcloud_networking_secgroup_rule_v2" "db_from_app" {
  security_group_id = opentelekomcloud_networking_secgroup_v2.db.id
  direction         = "ingress"
  ethertype         = "IPv4"
  protocol          = "tcp"
  port_range_min    = 5432
  port_range_max    = 5432
  remote_group_id   = opentelekomcloud_networking_secgroup_v2.app.id
}
