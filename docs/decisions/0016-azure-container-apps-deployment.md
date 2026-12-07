# ADR 0016 — Azure deployment on Container Apps with Terraform

**Context.** Atlas365 needs a reference production deployment on Azure: four images (web, API, worker, migration), PostgreSQL with pgvector, Redis, shared document storage, secret management and optional Azure OpenAI, without public data-service endpoints and without secrets in source control or Terraform state where avoidable. Kubernetes manifests exist for organisations that run AKS or another cluster.

**Decision.**
- Terraform (`infrastructure/terraform/azure`, azurerm 4.x) deploys Azure Container Apps (workload profiles environment in a VNet) instead of AKS: no cluster to operate, built-in revisions, managed identity, Key Vault references and Azure Files mounts.
- Only the web app has public ingress. The API has internal ingress and is reached through the web app's nginx, which proxies to its internal HTTPS address (`ATLAS_API_UPSTREAM`); the API trusts exactly three proxy hops (`TRUST_PROXY=3`).
- PostgreSQL Flexible Server uses private VNet access; Managed Redis, Key Vault, Azure Files and Azure OpenAI use private endpoints. Key Vault additionally accepts the deployer's public IP ranges so Terraform can write secrets.
- All runtime secrets live in Key Vault and reach the apps as Key Vault references through one user-assigned identity. Generated secrets (PostgreSQL password, `ATLAS_SECRETS_KEY`) and the registry password are ephemeral values written through write-only arguments, so they are not stored in the state.
- Azure OpenAI is optional and created with local (key) authentication disabled; the API reaches it through the private endpoint (its host is the only entry in `OUTBOUND_PRIVATE_HOST_ALLOWLIST`). Data-processing approval stays `false` unless set explicitly.
- Migrations run as a manually started Container Apps job per release; the API does not migrate on start.
- The configuration is checked offline in CI (`terraform validate`, `terraform test` with a mocked provider, `trivy config`); images are scanned after publishing (`trivy image`, CycloneDX SBOM).

**Consequences.** The configuration has not been applied to a subscription during development; the README lists what to verify on the first apply. Entra app registrations, DNS/custom domains and alerting stay manual. The Redis and storage account keys remain in the state, which must be stored with restricted access.
