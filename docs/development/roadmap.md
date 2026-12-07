# Development roadmap

Status as of the end of the Phase 1 build. "Done" means implemented **and** covered by automated tests or a recorded live run; anything else is listed under known limitations.

## Phase 1 — Foundation and AI assistant

| Capability | Status |
|---|---|
| Monorepo (npm workspaces, TS project references), lint, typecheck, build | Done |
| PostgreSQL + pgvector schema and migrations (Drizzle), idempotent reference-data seed | Done (migrations tested on PGlite; CI job runs them on PostgreSQL) |
| Embedded PGlite mode for development without Docker | Done |
| Configuration validation with production safety rules | Done |
| AI provider abstraction; Azure OpenAI (v1 API, key or Entra ID) and OpenAI-compatible providers | Done (tested with an OpenAI-compatible test double; **not yet run against a real Azure OpenAI deployment**) |
| Provider/model administration, write-only encrypted keys, data-processing approval, connection test | Done |
| Generic MCP client: discovery, capability inference, allowlist, pool, SSRF/size/time limits | Done (live-tested against learn.microsoft.com) |
| Microsoft Learn connector: search, full-article fetch with section extraction, code samples | Done (live-tested) |
| Research orchestrator: classification, source planning, retrieval, ranking, grounded generation | Done |
| Citation system and validation (markers, links, control identifiers, coverage) | Done |
| Verification statuses and notices from application logic | Done |
| Compliance source checks reported transparently (no frameworks ingested yet) | Done |
| Conversations: create, list, rename, delete, history, regenerate, stop, persistence across restarts | Done |
| SSE streaming with real research activity events | Done |
| Text attachments (configuration review) with validation and separate approval | Done |
| Assistant profiles (7 modes) as configurable instruction profiles | Done |
| Secret redaction before AI calls; prompt-injection fencing | Done |
| Entra ID token validation and RBAC on every endpoint; audit logging | Done (API tested with locally signed tokens) |
| Web app: chat, citations panel, verification, research activity, settings, audit log | Done (build + 59 component tests; streaming verified through the dev proxy; not yet reviewed visually in a browser) |
| Health endpoints, overview dashboard, structured logging with correlation ids, optional OpenTelemetry | Done |
| Background worker: MCP health checks, retention cleanup | Done (job logic tested; BullMQ/Redis wiring not run in this environment) |
| Docker Compose stack, Dockerfile, nginx, GitLab CI | Written; **not executed here (no Docker available during development)** |
| AI evaluation dataset and runner | Done (requires a configured AI provider to produce scores) |

## Phase 1 known limitations

- Microsoft Learn MCP results carry no publication or modification dates; citations show the retrieval time and "not provided by source". Outdated-documentation detection therefore needs Phase 3 change tracking.
- Microsoft Learn evidence ranking is lexical (the Learn MCP server does the semantic search); knowledge-base content uses hybrid search.
- Notices are plain strings; the web client infers their severity from keywords. A structured `{level, text}` notice format is planned.
- The web bundle's main chunk is ~1.5 MB (443 kB gzip), mostly syntax highlighting; split highlight languages on demand.
- Rate limiting, the "one answer per conversation" lock and interrupted-answer recovery assume a single API instance.
- Chat attachments are text formats only; PDF/Word documents go through the Knowledge Center instead.
- Architecture Advisor is not in the navigation because it is not implemented. (The Intelligence Center was added in Phase 3.)

## Phase 2 — Knowledge and compliance

| Capability | Status |
|---|---|
| Knowledge sources (upload / approved website), categories, data classification | Done |
| Document upload (PDF, Word, Markdown, text, JSON, HTML) with validation; originals in object storage (filesystem driver) | Done (PDF and Word extraction tested with generated files) |
| Ingestion pipeline: extraction → normalisation → metadata → structure-aware chunking → embeddings → indexing | Done |
| Content hashing, duplicate detection, document versioning (previous versions retained), re-indexing, retry, failure recording | Done |
| Ingestion history and status monitoring | Done |
| Background ingestion (BullMQ worker) / in-process ingestion without Redis | Done (in-process path tested; BullMQ path not executed — no Redis available) |
| Approved website content with robots.txt, scheduled sync, change detection | Done (tested against a local site) |
| Embedding models (provider abstraction), fixed 1536-dimension pgvector index (HNSW) | Done (tested with an OpenAI-compatible test double; not run against a real embedding deployment) |
| Hybrid search (Dutch/English full-text + vector + exact control ids, RRF), metadata filters | Done |
| Embeddings and retrieval gated by classification and provider approval | Done |
| Compliance frameworks, versions (lifecycle, dates, verification), structured controls with requirement levels | Done |
| Imports: OSCAL catalog, CSV/JSON control tables, framework documents; licence enforcement | Done (live-verified with the official NIST SP 800-53 5.2.0 OSCAL catalog downloaded through the API) |
| BIO2 / CIS content | Import paths implemented; no content is bundled (BIO2 must be exported from the official publication; CIS only from licensed documents) |
| Compliance-aware answers: framework controls as cited evidence with id, version, publisher, dates; organisation policies; internal knowledge | Done |
| Control-identifier verification against retrieved framework evidence | Done |
| Cross-framework mapping foundations (official / organisation / AI-suggested origin, review status) | Done (AI suggestion generation not implemented) |
| Knowledge domains administration | Done |
| Knowledge Center and Compliance Center UI | Done (component tests; reviewed in a browser with the NIST SP 800-53 catalog loaded) |

### Phase 2 known limitations

- No OCR: scanned PDFs without a text layer are rejected.
- AI-suggested control mappings are modelled but not generated.
- Changing the embedding model requires manual re-indexing of documents.

## Phase 3 — Intelligence

| Capability | Status |
|---|---|
| Monitored sources: Microsoft 365 Roadmap, MSRC security updates, Microsoft Graph changelog, Entra / Intune / Defender XDR / Purview What's New (via Learn MCP), NIST OSCAL releases | Done (all live-verified through the API; seeded disabled, opt-in) |
| Configurable sync intervals, scheduled sync in the worker, "Sync now" in the API | Done (scheduled path not executed — no Redis available) |
| Change detection, item version history with field-level changes, removal tracking, update history | Done |
| Source health (last sync, status, error), failure notifications | Done |
| Deprecation and retirement tracking (keyword based), preview/GA/licensing/critical flags | Done |
| Notifications (broadcast, per-user read state) | Done |
| Intelligence dashboard API (totals, recent changes, deprecations, critical advisories, source health) | Done |
| AI-generated impact assessments grounded in the item, Microsoft Learn and compliance sources | Done (tested with test doubles) |
| Intelligence Center UI and notifications bell | Done (component tests; reviewed in a browser with live feeds, in dark and light themes and at phone width; fixed: portal layer covering the app, table column sizing and overlap, navigation shrinking on wide pages, tables widening the page on phones, top-bar overflow on phones) |
| Microsoft 365 Message Center / service health | Not implemented (requires tenant Graph access — Phase 5) |
| BIO2 and CIS release monitoring | Not implemented (no machine-readable official feeds; manual imports) |

## Phase 4 — Enterprise readiness (in progress)

| Capability | Status |
|---|---|
| Entra ID token validation and RBAC in the API | Done (Phase 1, tested with locally signed tokens) |
| Entra sign-in in the web client (MSAL) | Implemented; not verified against a real tenant |
| Audit logging | Done |
| Redis-backed rate limiting shared across API replicas | Done (used when `REDIS_URL` is set; script mapping unit-tested, not run against Redis) |
| Proxy hop count for client addresses (`TRUST_PROXY=<n>`) | Done (tested) |
| Secrets key rotation (`npm run rotate-secrets -w @atlas365/database`) | Done (tested) |
| Kubernetes manifests (Kustomize base, restricted pod security, probes, PDB, network policy) | Written; not applied to a cluster |
| Backup and recovery procedures | Documented in `operations.md` |
| Key Vault integration | Azure: Key Vault references in Container Apps through a managed identity (Terraform). Kubernetes: secret injection (CSI driver / External Secrets / Infisical operator). No SDK integration in the application |
| Terraform for Azure (Container Apps, PostgreSQL, Managed Redis, Key Vault, Azure Files, optional Azure OpenAI, private networking) | Written; `terraform validate`, offline `terraform test` (4 runs) and Trivy scan pass; not applied to a subscription |
| Per-source access control for knowledge content (allowed roles per source, enforced in listings, downloads, search and chat retrieval) | Done (tested with Entra-mode tokens) |
| Terraform for T Cloud Public (server with Docker Compose, RDS PostgreSQL with pgvector, DCS Redis, dedicated load balancer, NAT; two-stage apply) | Written; `terraform validate` and 11 offline `terraform test` runs pass (including rendering the server configuration); not applied to a project |
| S3-compatible document storage (`STORAGE_DRIVER=s3`: T Cloud Public OBS, AWS S3, MinIO); T Cloud Public uses a versioned, encrypted OBS bucket with a dedicated least-privilege user instead of a data disk | Done (tested against a local S3 test double and end to end through the API; Terraform: 11 offline test runs; not run against OBS) |
| Private CA certificates for PostgreSQL and Redis (`DATABASE_SSL_CA_FILE`, `REDIS_TLS_CA_FILE`) | Done (configuration tests; not run against a TLS database or Redis in this environment) |
| Container image scanning | CI jobs: `trivy config` (IaC, passes locally with no HIGH/CRITICAL findings) and `trivy image` with SBOM after publishing (not run: needs the registry) |
| Penetration test, DPIA | Not started (organisational activities) |

## Phase 5 — Organisational and tenant intelligence

Read-only Microsoft Graph connectors (separate package), tenant configuration analysis, Conditional Access and Intune reviews, baseline drift detection across ~10 tenants via GDAP, evidence collection. Any write operation requires explicit authorisation and human approval.

## Immediate next tasks

1. Run `docker compose up --build` and the GitLab pipeline on infrastructure with Docker; fix any image issues.
2. Configure a real Azure OpenAI chat deployment and an embedding deployment (`text-embedding-3-*`, 1536 dimensions), import NIST SP 800-53 and BIO2, run `npm run eval` and review the report.
3. Register the Entra applications (see `entra-id.md`) and test sign-in end to end.
4. Enable the intelligence sources you want.
5. Apply the Terraform configuration to a test subscription and work through the first-apply checklist in `infrastructure/terraform/README.md`; run the image scan jobs.
