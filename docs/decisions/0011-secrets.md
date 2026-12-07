# ADR 0011 — Secrets

**Decision.** Administrator-entered secrets (AI provider keys, MCP credentials) are encrypted with AES-256-GCM using `ATLAS_SECRETS_KEY`, with the row/column bound as additional authenticated data. Alternatively a provider can reference an environment variable, which a secret manager (Infisical, Key Vault CSI, Kubernetes secrets) injects. Secrets are write-only through the API. Azure OpenAI can use Entra ID (managed identity) instead of keys.

**Consequences.** Database backups alone do not expose secrets. The secrets key must be backed up and managed separately.
