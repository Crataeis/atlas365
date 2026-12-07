# ADR 0017 — T Cloud Public deployment: one server with Docker Compose and managed data services

**Context.** The organisation runs its cloud workloads on T Cloud Public (formerly Open Telekom Cloud) and asked for a deployment with "a machine, a database etc." The platform offers managed PostgreSQL (RDS, with pgvector from version 12) and managed Redis (DCS), a dedicated load balancer and a NAT gateway, all available in the `opentelekomcloud` Terraform provider. It has KMS but no secrets manager in Terraform, and the provider has no write-only arguments.

**Decision.**
- `infrastructure/terraform/t-cloud-public` deploys one Ubuntu server (ECS) that runs the existing images (`migrate`, `api`, `worker`, `web`) with Docker Compose, configured by cloud-init. A single API instance also avoids the multi-instance limitations listed in the roadmap.
- RDS for PostgreSQL and DCS for Redis are private (data subnet, security group / whitelist limited to the server) and use TLS. Their certificates are signed by platform CAs, so Atlas365 gained `DATABASE_SSL_CA_FILE` and `REDIS_TLS_CA_FILE`; verification is never turned off. The Redis CA comes from a Terraform data source; the RDS CA is downloaded from the console, hence a two-stage apply (`deploy_app`).
- pgvector is installed with `opentelekomcloud_rds_postgres_extension_v3`. Because the provider cannot create databases or users, Atlas365 uses the default `postgres` database and the `root` user (documented follow-up: a least-privilege user).
- The dedicated load balancer is the only public entry point (HTTPS with the organisation's certificate, TLS 1.2+, HTTP redirect, optional client allowlist). The server has no public IP unless SSH ranges are configured; outbound traffic uses the NAT gateway.
- Releases replace the server (new image tag → new cloud-init); documents live in an OBS bucket (ADR 0018; originally a re-attached data disk), so the server keeps no data. Migrations run in the `migrate` container before the API starts.
- Generated secrets are stored in the Terraform state and the server's user data; this is documented with the required protections (encrypted, access-restricted OBS state bucket; restricted ECS read permissions). A rotated secrets key is passed in `atlas_secrets_key` so a release does not revert it.
- The rendering of cloud-init and Compose is a separate module without cloud resources, so offline tests render and parse it.

**Consequences.** Short downtime per release and no horizontal scaling (one server). Not yet applied to a project: the README lists first-apply checks (image names, flavors, certificate host names, OBS access, Redis `maxmemory-policy`, set manually because its parameter ID could not be confirmed).
