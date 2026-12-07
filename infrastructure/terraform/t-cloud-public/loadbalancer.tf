# Dedicated load balancer with its own public IP: the only public entry point. TLS terminates
# here with your certificate; HTTP is redirected to HTTPS.

data "opentelekomcloud_lb_flavor_v3" "l7" {
  name = var.lb_l7_flavor
}

resource "opentelekomcloud_lb_loadbalancer_v3" "main" {
  name               = "elb-${var.name}"
  router_id          = opentelekomcloud_vpc_v1.main.id
  network_ids        = [opentelekomcloud_vpc_subnet_v1.app.id]
  subnet_id          = opentelekomcloud_vpc_subnet_v1.app.subnet_id
  availability_zones = [var.availability_zones[0]]
  l7_flavor          = data.opentelekomcloud_lb_flavor_v3.l7.id

  public_ip {
    ip_type               = "5_bgp"
    bandwidth_name        = "bw-${var.name}-elb"
    bandwidth_size        = var.bandwidth_mbit
    bandwidth_share_type  = "PER"
    bandwidth_charge_mode = "traffic"
  }

  tags = local.tags
}

resource "opentelekomcloud_lb_certificate_v3" "site" {
  name        = "cert-${var.name}"
  type        = "server"
  domain      = var.domain_name
  certificate = var.tls_certificate
  private_key = var.tls_private_key
}

# Optional client allowlist (e.g. your organisation's egress addresses).
resource "opentelekomcloud_lb_ipgroup_v3" "clients" {
  count = length(var.allowed_client_cidrs) > 0 ? 1 : 0
  name  = "ipg-${var.name}-clients"
  dynamic "ip_list" {
    for_each = var.allowed_client_cidrs
    content {
      ip = ip_list.value
    }
  }
}

resource "opentelekomcloud_lb_listener_v3" "https" {
  name                      = "https"
  loadbalancer_id           = opentelekomcloud_lb_loadbalancer_v3.main.id
  protocol                  = "HTTPS"
  protocol_port             = 443
  default_tls_container_ref = opentelekomcloud_lb_certificate_v3.site.id
  tls_ciphers_policy        = "tls-1-2-strict"
  http2_enable              = true
  # Long timeouts for streamed (Server-Sent Events) answers.
  client_timeout = 300
  member_timeout = 300

  insert_headers {
    forwarded_host     = true
    forwarded_port     = true
    forwarded_for_port = false
  }

  dynamic "ip_group" {
    for_each = opentelekomcloud_lb_ipgroup_v3.clients
    content {
      id     = ip_group.value.id
      enable = true
      type   = "white"
    }
  }
}

resource "opentelekomcloud_lb_listener_v3" "http" {
  name            = "http-redirect"
  loadbalancer_id = opentelekomcloud_lb_loadbalancer_v3.main.id
  protocol        = "HTTP"
  protocol_port   = 80
}

resource "opentelekomcloud_lb_policy_v3" "redirect_to_https" {
  name                 = "redirect-to-https"
  listener_id          = opentelekomcloud_lb_listener_v3.http.id
  action               = "REDIRECT_TO_LISTENER"
  redirect_listener_id = opentelekomcloud_lb_listener_v3.https.id
  position             = 1
}

resource "opentelekomcloud_lb_pool_v3" "web" {
  name         = "pool-${var.name}-web"
  listener_id  = opentelekomcloud_lb_listener_v3.https.id
  protocol     = "HTTP"
  lb_algorithm = "ROUND_ROBIN"
}

resource "opentelekomcloud_lb_monitor_v3" "web" {
  pool_id        = opentelekomcloud_lb_pool_v3.web.id
  type           = "HTTP"
  monitor_port   = 8080
  url_path       = "/api/health/ready"
  expected_codes = "200"
  delay          = 10
  timeout        = 5
  max_retries    = 3
}

resource "opentelekomcloud_lb_member_v3" "app" {
  count         = var.deploy_app ? 1 : 0
  pool_id       = opentelekomcloud_lb_pool_v3.web.id
  address       = opentelekomcloud_compute_instance_v2.app[0].access_ip_v4
  protocol_port = 8080
  subnet_id     = opentelekomcloud_vpc_subnet_v1.app.subnet_id
}
