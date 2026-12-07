# Terraform: T Cloud Public deployment

Deploys Atlas365 to T Cloud Public (formerly Open Telekom Cloud) with the `opentelekomcloud` provider: one server running the containers with Docker Compose, managed PostgreSQL with pgvector, managed Redis and a load balancer with your TLS certificate.

It has been validated and tested offline (`terraform validate`, 8 `terraform test` runs with a mocked provider, including rendering and YAML-parsing the server configuration). **It has not been applied to a T Cloud Public project yet**: expect to adjust details on the first apply (see the checklist below).

## What it creates

| Resource | Purpose |
|---|---|
| VPC with an app subnet and a data subnet | Private network |
| NAT gateway + EIP (SNAT for the app subnet) | Outbound internet for the server (image registry, Microsoft Learn, update feeds, AI provider) |
| Dedicated load balancer with public IP | The only public entry point: HTTPS (TLS 1.2+, your certificate), HTTP redirected to HTTPS, optional client IP allowlist, health check on `/api/health/ready` |
| Server (ECS, Ubuntu 24.04) | Docker Compose: `migrate`, `api`, `worker`, `web`; no public IP unless `ssh_allowed_cidrs` is set |
| OBS bucket (private, versioned, KMS-encrypted, `prevent_destroy`) | Original documents (S3 API). Deleted or replaced documents stay recoverable for `storage_version_retention_days` (default 30) |
| IAM user `<name>-storage` (programmatic access only) + access key | Used by Atlas365 for the bucket; it has no IAM permissions, the bucket policy grants it object read/write/delete on this bucket only |
| RDS for PostgreSQL (TLS, private, automated backups, optional HA) | Application database; pgvector installed with `opentelekomcloud_rds_postgres_extension_v3` |
| DCS for Redis 6.0 (TLS, whitelist: app subnet only) | BullMQ queues and rate-limit counters |
| Security groups | Server: port 8080 from the app subnet only; database: 5432 from the server's security group only |

Not created: DNS records (point your domain at the `load_balancer_ip` output), the Entra app registrations (`docs/development/entra-id.md`). The server keeps no data: documents are in OBS, everything else is in the database.

## Security notes

- **Certificates are verified everywhere.** The database and Redis use the platform's own certificate authorities; the server receives both CA certificates and Atlas365 verifies the servers with them (`DATABASE_SSL_CA_FILE`, `REDIS_TLS_CA_FILE`).
- **Secrets are in the Terraform state.** This provider has no write-only arguments and the platform has no secrets manager integration in Terraform, so the database and Redis passwords, the storage user's access key, the secrets encryption key, the registry password and the TLS private key are in the state. Use the OBS backend below with server-side encryption and restrict access to the bucket.
- **Secrets are in the server's user data.** The server receives its configuration through cloud-init; on the server it is written to root-only files (`/etc/atlas365/atlas365.env`, mode 0600). Users with permission to read server details in the console/API can read user data: restrict ECS permissions accordingly.
- **Database user.** The provider cannot create databases or users, so Atlas365 uses the instance's `root` user and default `postgres` database. Creating a dedicated least-privilege user is a manual follow-up.
- **Document storage access.** Creating the storage user needs the **Security Administrator** role for the account running Terraform. Without it, have an administrator create a programmatic-only IAM user with an access key and no permissions, and pass `storage_user_id`, `TF_VAR_storage_access_key_id` and `TF_VAR_storage_secret_access_key`; the bucket policy grants that user access. Atlas365 reaches OBS over HTTPS through the NAT gateway.
- **No SSH from the internet by default.** Use the console's remote login, or set `ssh_allowed_cidrs` to give the server a public IP with SSH open to those ranges only.

## Usage

Credentials come from the environment, never from files in this directory:

```sh
export OS_ACCESS_KEY=<access key> OS_SECRET_KEY=<secret key>
export TF_VAR_registry_password=<GitLab deploy token with read_registry>
export TF_VAR_tls_private_key="$(cat atlas365.example.nl.key)"
cd infrastructure/terraform/t-cloud-public
cp terraform.tfvars.example terraform.tfvars   # adjust; git-ignored
terraform init \
  -backend-config="bucket=<state bucket>" \
  -backend-config="key=atlas365/terraform.tfstate" \
  -backend-config="region=eu-de" \
  -backend-config="endpoints={s3=\"https://obs.eu-de.otc.t-systems.com\"}" \
  -backend-config="skip_region_validation=true" \
  -backend-config="skip_credentials_validation=true" \
  -backend-config="skip_requesting_account_id=true" \
  -backend-config="skip_s3_checksum=true"
```

(The OBS backend uses the same access key; export it also as `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` for the S3 backend. Use an access key rather than a user name and password: the provider manages OBS buckets with access keys only.)

### Stage 1: network, database, Redis, document bucket, load balancer

```sh
terraform apply            # deploy_app = false
```

Then:

1. Create a DNS A record for `domain_name` pointing at the `load_balancer_ip` output.
2. In the console, open the RDS instance (`postgres_instance_id`) and download its **SSL certificate** (CA). Put the PEM into `postgres_ca_certificate`.
3. In the DCS instance's **Parameters**, set `maxmemory-policy` to `noeviction` (BullMQ requires it).

### Stage 2: the application server

```sh
terraform apply -var deploy_app=true
```

cloud-init installs Docker, writes the configuration and starts the containers; the `migrate` container applies database migrations before the API starts. After a few minutes `https://<domain_name>/api/health/ready` should return `{"status":"ok"}`. Add `https://<domain_name>` as a SPA redirect URI on the web app registration and sign in with a user who has the Administrator app role.

### Releases

```sh
terraform apply -var deploy_app=true -var image_tag=<new commit sha>
```

Changing the tag replaces the server (a few minutes of downtime; one server, by design). Documents (OBS), database and Redis are untouched; migrations run automatically on start.

## Operations

- **Database:** automated RDS backups (`postgres_backup_days`, default 7 days) with point-in-time restore in the console.
- **Documents:** the bucket is versioned: a deleted or overwritten document can be restored from its previous version in the OBS console for `storage_version_retention_days`, after which old versions are removed (so deletions eventually become final). OBS stores data redundantly within the region; for a copy in another region, add cross-region replication (`opentelekomcloud_obs_bucket_replication`).
- **Rotating the storage access key:** for the Terraform-created user, `terraform apply -replace='opentelekomcloud_identity_credential_v3.storage[0]' -var deploy_app=true` creates a new key and recreates the server with it.
- **Secrets key:** keep a copy of `terraform output -raw atlas_secrets_key` in your password manager; it is needed to read stored AI provider keys after a restore.
- **Rotating the secrets key:** generate a new key, run the rotation on the server (`docker compose run --rm -e ATLAS_SECRETS_KEY_OLD=<current> -e ATLAS_SECRETS_KEY=<new> --entrypoint node migrate dist/rotate-secrets-cli.js` in `/opt/atlas365`), then apply with `TF_VAR_atlas_secrets_key=<new>` so the server is recreated with the new key. Keep passing it on later applies.
- **Logs:** `docker compose -f /opt/atlas365/docker-compose.yml logs -f api` on the server.

## Offline checks

```sh
terraform fmt -check -recursive
terraform init -backend=false
terraform validate
terraform test     # mocked provider + rendering of the server configuration
```

The same checks run in the `terraform` CI job. Trivy's misconfiguration scan covers this directory too, but it has few or no rules for this provider, so a clean result says little here.

## Checklist for the first apply

- Image name: `server_image_regex` matches a public Ubuntu 24.04 image in your region.
- Flavors exist in your region: `server_flavor`, `postgres_flavor`, `redis_flavor` (with `redis_capacity_gb`), `lb_l7_flavor`.
- `dns_servers` match your region (defaults are eu-de).
- Document storage works: upload a document in the Knowledge Center and download its original. If OBS rejects uploads with an access error, check the bucket policy (OBS format: `domain/<account id>:user/<user id>`) and whether KMS-encrypted uploads require the storage user to have KMS permissions in your account (if so, grant it access to the bucket's key only, or set `storage_kms_key_id` to a dedicated key).
- `obs_endpoint`: the default `https://obs.<region>.otc.t-systems.com` is correct for your region.
- The RDS server certificate matches the host name Atlas365 uses (`postgres_host` output: the private DNS name if the instance has one, otherwise the IP). If verification fails with a host name error, check which names the certificate contains.
- The DCS certificate matches the Redis host name (`redis_host` output).
- `docker.io` and `docker-compose-v2` install from the image's package sources.
