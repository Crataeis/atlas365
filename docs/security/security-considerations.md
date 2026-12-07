# Security considerations

This document describes the threat model, the controls implemented in Phase 1 and the gaps that must be closed before organisational production use.

## Assets

- Conversation content (questions may describe internal architecture, incidents or misconfigurations).
- Attachments (policy exports, scripts) — treated as sensitive by default.
- AI provider credentials and MCP credentials.
- Audit trail and research traces.
- Integrity of answers (citations, compliance statements).

## Threats and controls

| Threat | Controls (implemented) |
|---|---|
| Unauthenticated access | Global guard; every route is protected unless `@Public()` (health, auth config). Entra ID access tokens validated: signature (tenant JWKS), issuer (v1/v2), audience, expiry, tenant, delegated scope; app-only tokens rejected; users without an Atlas365 app role are refused. |
| Privilege escalation | Permission-based RBAC (`ROLE_PERMISSIONS`), deny-by-default when a route lacks a permission declaration, denials audited. |
| Development auth reaching production | Configuration refuses `AUTH_MODE=development` (and PGlite, missing secrets key, content logging) when `NODE_ENV` or `ATLAS_ENVIRONMENT` is `production`; startup fails. A warning is logged on every dev-mode start. |
| Cross-user data access | All conversation, attachment and research-run queries are scoped to the owner; foreign ids return 404. Tested. |
| SSRF via admin-configurable endpoints (MCP, AI providers) | http(s) only, no credentials in URLs, plain http and private ranges only for explicitly allow-listed hosts, every resolved IP checked **at connect time** (DNS rebinding), redirects re-validated (max 3), header timeout, response size cap. Endpoints validated on save. All MCP traffic is initiated by the backend. |
| Malicious MCP server / tool misuse | Tools discovered dynamically; capability inferred from input schema; new tools blocked by default (on the Microsoft Learn server only tools that declare `readOnlyHint` and match a known capability are allowed automatically); the allowlist is enforced inside the client before any request; every call recorded in `tool_executions`; result size limits. The model never chooses tools freely in Phase 1 — the orchestrator decides. |
| Prompt injection via retrieved documents or attachments | Untrusted content wrapped in `<untrusted_source>` / `<untrusted_attachment>` blocks, delimiter look-alikes and control/bidi characters neutralised, base policy (first in the system prompt, not editable by profiles) forbids following embedded instructions, injection-like text in attachments reported to the user. Post-generation validation removes fabricated citations and links not backed by sources; links found inside retrieved content are only trusted on the source's own host or Microsoft domains. Adversarial tests cover these cases. |
| Fabricated citations / control identifiers | Citations come only from retrieval results; invalid markers removed; unverified framework identifiers flagged; compliance sources without ingested content are reported as unavailable; the base policy forbids claiming compliance. |
| Secrets sent to an external AI provider | Credential redaction (keys, JWTs, connection strings, SAS signatures, private keys, Entra client secrets…) applied to questions, history and attachments before any provider call (configurable, on by default). |
| Unapproved data processing | A provider cannot be used for chat until an administrator records data-processing approval (who/when/notes). Changing the endpoint revokes approval. Attachments need a separate `allowAttachmentContent` approval. |
| Credential disclosure | Provider and MCP secrets are write-only via the API, encrypted at rest (AES-256-GCM, AAD bound to row/column), never logged (pino redaction, audit detail redaction), never sent to the browser. Keys can instead be referenced from environment variables (secret manager injection). |
| Abuse / cost exhaustion | Per-user rate limits (general and stricter chat limit), one concurrent answer per conversation, body size limits (256 KB JSON, 512 KB attachments), max 5 attachments per message. |
| Knowledge content reaching unapproved providers | Every document and source has a classification (`public`, `internal`, `confidential`). Embeddings are only created, and retrieved content is only placed in prompts, when the provider's approval covers that classification (`internal`/`confidential` need the document-content approval). Restricted framework content is `confidential`. Tested. |
| Knowledge content visible to the wrong users | Sources can be restricted to application roles. Restricted documents are hidden from listings, return 404 on detail/download, are excluded from search, and are never retrieved into chat answers or impact assessments of users without a permitted role (knowledge administrators see all). Tested. |
| Licence violations | Restricted frameworks (CIS, ISO) need an explicit licence confirmation per import and can never be downloaded automatically; website sources only fetch administrator-approved URLs and respect robots.txt. |
| Malicious documents | Extension allowlist, 25 MB limit, parsers run on server-side buffers (pdf.js, mammoth) without executing content, HTML scripts/forms stripped before conversion, originals served back only as attachments with `nosniff` and a sandbox CSP, retrieved text fenced as untrusted data in prompts. |
| Unwanted outbound traffic / scraping | Intelligence sources are official machine-readable feeds, seeded disabled and enabled per source by an administrator; Learn pages are read through the official MCP server; website knowledge sources only fetch approved URLs and honour robots.txt; all requests use the SSRF-guarded fetch with size and time limits. |
| Upload abuse | Extension allowlist, size limit, strict UTF-8 decoding, NUL byte rejection, JSON syntax validation, SHA-256 recorded, single use. |
| Web attacks | Helmet security headers (CSP, frame-ancestors none, nosniff, referrer policy, HSTS in production), strict CORS origins, no cookies (bearer tokens), Markdown rendered without raw HTML, external links `noopener noreferrer`. |
| Repudiation | Audit log for configuration changes, approvals, tests, deletions, authorisation failures and retention runs, with correlation ids. |
| Over-retention | Configurable retention for conversations, research runs and audit logs (worker). |

## Data-processing guidance

1. Approve a provider only after the organisation has assessed the provider contract and data residency (for Azure OpenAI: region, abuse monitoring settings, data retention).
2. Prefer Microsoft Entra ID (managed identity) over API keys for Azure OpenAI (`authType: entra-id`).
3. Enable `allowAttachmentContent` only for providers approved for confidential documents.
4. Keep `redactSecretsBeforeAi` enabled. Redaction is pattern-based and reduces, but does not eliminate, risk.

## Secret management

- `ATLAS_SECRETS_KEY` is mandatory in production and must come from a secret manager (Infisical, Azure Key Vault via CSI driver, Kubernetes secret). Losing it makes stored provider/MCP secrets unreadable; rotate it with `npm run rotate-secrets -w @atlas365/database` (see `docs/development/operations.md`).
- No secrets are committed; `.env` is git-ignored; CI runs gitleaks and `npm audit`.

## Known gaps before production

- The web client's Microsoft Entra sign-in (MSAL) is implemented but has not been tested against a real tenant.
- No WAF; the built-in rate limiter is shared through Redis when `REDIS_URL` is set (per process otherwise).
- Redaction and injection detection are heuristic.
- Document parsing runs in the API/worker process; isolate it (separate container, resource limits) before accepting untrusted uploads at scale.
- No malware scanning of uploads (text-only formats reduce exposure).
- Container images have not been built or scanned in this environment (no Docker available during Phase 1 development).
- Penetration test and formal DPIA pending.
