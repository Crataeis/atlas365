output "load_balancer_ip" {
  description = "Public IP of the load balancer: create a DNS A record for domain_name pointing here."
  value       = opentelekomcloud_lb_loadbalancer_v3.main.public_ip[0].address
}

output "web_url" {
  description = "Address of Atlas365 (register it as a SPA redirect URI on the web app registration)."
  value       = local.public_url
}

output "postgres_instance_id" {
  description = "RDS instance: download its SSL CA certificate from the console for stage 2."
  value       = opentelekomcloud_rds_instance_v3.postgres.id
}

output "postgres_host" {
  value = local.postgres_host
}

output "redis_host" {
  value = opentelekomcloud_dcs_instance_v2.redis.domain_name
}

output "documents_bucket" {
  description = "OBS bucket with the original documents (versioned: restore deleted documents here)."
  value       = opentelekomcloud_obs_bucket.documents.bucket
}

output "server_private_ip" {
  value = var.deploy_app ? opentelekomcloud_compute_instance_v2.app[0].access_ip_v4 : null
}

output "server_ssh_ip" {
  value = length(opentelekomcloud_vpc_eip_v1.ssh) > 0 ? opentelekomcloud_vpc_eip_v1.ssh[0].publicip[0].ip_address : null
}

output "atlas_secrets_key" {
  description = "Copy to your secret store: needed to decrypt stored provider keys after a restore."
  value       = local.secrets_key
  sensitive   = true
}
