# Terraform: Azure deployment

Two deployments: **Azure** (this page, `azure/`) and **T Cloud Public** ([`t-cloud-public/`](t-cloud-public/README.md)).

`azure/` deploys Atlas365 to Azure Container Apps with private data services. It has been validated and tested offline (`terraform validate`, `terraform test` with a mocked Azure provider, Trivy misconfiguration scan). **It has not been applied to an Azure subscription yet**: expect to fix details on the first apply.

## What it creates

| Resource | Purpose |
|---|---|
| Virtual network with three subnets | Container Apps (delegated), PostgreSQL (delegated), private endpoints |
| Container Apps environment (workload profiles, zone-redundant, mTLS between apps) | Hosts the apps below; logs to Log Analytics |
| `ca-<name>-web` (public ingress, optional IP allowlist) | SPA + nginx; proxies `/api` to the API's internal address |
| `ca-<name>-api` (internal ingress only) | API, 2–5 replicas, health probes |
| `ca-<name>-worker` (no ingress) | Scheduled jobs and document ingestion |
| `caj-<name>-migrate` (manual job) | Database migrations, run once per release |
| PostgreSQL Flexible Server 17 (private access, TLS required, `vector` allow-listed) | Application database |
| Azure Managed Redis (private endpoint, not clustered, no eviction) | BullMQ queues and shared rate-limit counters |
| Storage account + Azure Files share (private endpoint) | Original documents at `/data/storage` |
| Key Vault (RBAC, purge protection, private endpoint, public access only from `deployer_ip_ranges`) | `atlas-secrets-key`, `database-url`, `redis-url`, `registry-password` |
| User-assigned managed identity | Reads Key Vault secrets; calls Azure OpenAI with Entra ID (`AZURE_CLIENT_ID`) |
| Azure OpenAI (optional, `create_openai`) | Entra ID only (`local_auth_enabled = false`), private endpoint, role *Cognitive Services OpenAI User* for the identity |

Not created: the Entra app registrations (see `docs/development/entra-id.md`), DNS / custom domain, and Azure Monitor alerts.

## Secrets and state

- The PostgreSQL password, the secrets encryption key and the registry password are generated or passed as **ephemeral values** and written with write-only arguments: they never enter the Terraform state.
- The state still contains the Redis access key and the storage account key (Azure returns them as attributes). Keep the state in a storage account with restricted access.
- `atlas-secrets-key` is written once. Rotate it with the `rotate-secrets` command (`docs/development/operations.md`) and store the new value in Key Vault yourself; Terraform will not overwrite it.
- To change the PostgreSQL password, increase `postgres_password_version` and apply (it updates the server and `database-url` together), then restart the API and worker revisions.
- `AZURE_OPENAI_DATA_PROCESSING_APPROVED` follows `openai_data_processing_approved` (default `false`). Set it only after your organisation has approved sending prompts and retrieved content to the resource.

## Usage

```sh
cd infrastructure/terraform/azure
cp terraform.tfvars.example terraform.tfvars    # adjust; git-ignored
export TF_VAR_registry_password=<deploy token with read_registry>
terraform init \
  -backend-config="resource_group_name=<state rg>" \
  -backend-config="storage_account_name=<state account>" \
  -backend-config="container_name=tfstate" \
  -backend-config="key=atlas365-production.tfstate" \
  -backend-config="use_azuread_auth=true"
terraform plan -out atlas365.tfplan
terraform apply atlas365.tfplan
```

Per release (images tagged with the commit SHA by the GitLab pipeline):

1. `terraform apply -var image_tag=<sha>`. The new API revision starts but `DATABASE_MIGRATE_ON_START` is `false`.
2. `az containerapp job start -g <resource_group> -n <migration_job>` and wait for it to succeed (migrations are idempotent and backwards compatible within a release).
3. Check `/api/health/ready` through the web address.

After the first apply: add the `web_url` output as a SPA redirect URI on the web app registration, then sign in with a user who has the Administrator app role.

## Offline checks

```sh
terraform fmt -check -recursive
terraform init -backend=false
terraform validate
terraform test          # mocked Azure provider; checks settings and guards, not Azure acceptance
```

The same checks run in the `terraform` CI job; the `iac-scan` job runs `trivy config` over all of `infrastructure/`.

## Points to verify on the first apply

- `clustering_policy = "NoCluster"` is accepted for the chosen Redis SKU (if not, use `EnterpriseCluster`; the rate-limit keys already share a hash tag).
- Container Apps can resolve Key Vault references through the private endpoint.
- The SMB mount is writable by the containers' `node` user.
- `TRUST_PROXY = 3` matches the number of proxies (web ingress, nginx, API ingress), so rate limits see the client address.
