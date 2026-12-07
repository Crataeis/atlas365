<img src="assets/icon.svg" width="64" height="64" alt="">

# Atlas365 — Microsoft 365 Intelligence & Compliance Platform

Atlas365 is a conversational research assistant for Microsoft 365 engineers, architects, security specialists and administrators. Instead of answering from model memory, every question runs through a controlled research pipeline: it searches and reads **official Microsoft Learn documentation through Microsoft's MCP server**, answers from that evidence with numbered citations, and then validates the answer against what was actually retrieved. Sources that could not be consulted (for example compliance frameworks that are not ingested yet) are reported explicitly.

> **Status: Phases 1–3 (AI assistant, knowledge and compliance, intelligence).** See [what is verified](#verification-status) and the [roadmap](docs/development/roadmap.md). Do not use with organisational data before the Phase 4 items in the security document are closed.

## Features

### Phase 1 — AI assistant

- Chat with streaming answers (SSE), conversation history, rename, delete, regenerate, stop, Dutch and English.
- Seven operating modes as configurable instruction profiles: general, security advisor, compliance advisor, solution architect, troubleshooting, configuration reviewer, documentation.
- Research pipeline: question classification (Microsoft products via configurable knowledge domains), Microsoft Learn search, full-article retrieval with section extraction, code samples, compliance-relevance analysis, evidence ranking, grounded generation.
- Live research activity that reflects real backend work ("Searching Microsoft Learn: …", "Retrieving official documentation: …", "Checking BIO2 …").
- Structured citations (title, publisher, URL, section, retrieval date, excerpt, tool/server) with an evidence panel; fabricated citation markers and unsupported links are removed; unverified framework identifiers are flagged.
- Per-source verification status computed by application logic: verified, partially verified, source unavailable, insufficient evidence, not applicable; evidence coverage as "X of Y statements cited".
- Text attachments for configuration review (JSON, PowerShell, YAML, XML, CSV, Markdown, text) treated as untrusted data.
- Administration: AI providers and models (Azure OpenAI v1 API with API key or Entra ID; OpenAI-compatible endpoints), data-processing approval, MCP servers with tool discovery, tool allowlist and connection tests, assistant profiles, retention settings, audit log.
- Security: Entra ID token validation and RBAC on every endpoint, development auth that cannot start in production, SSRF protection with connect-time IP checks, encrypted secrets, credential redaction before AI calls, prompt-injection fencing, rate limits, audit trail.
- Operations: health endpoints, overview dashboard (component health, tokens, estimated cost, failures, latency), structured logs with correlation ids, optional OpenTelemetry, background worker (MCP health checks, retention).

### Phase 2 — Knowledge and compliance

- **Knowledge Center:** upload PDF, Word, Markdown, text, JSON and HTML documents or register approved web pages (robots.txt respected, scheduled sync). Each source has a category (internal knowledge or organisation policy) and a data classification (public, internal, confidential).
- **Ingestion pipeline:** extraction → normalisation → metadata → structure-aware chunking (headings, page numbers and control identifiers kept together) → embeddings → indexing. Content hashing and duplicate detection, document versions (previous versions kept), re-indexing, retries and an ingestion history.
- **Hybrid search:** Dutch/English full-text search, pgvector semantic search and exact control-identifier matching, fused by rank. Works full-text-only without an embedding model.
- **Compliance Center:** frameworks with versions, lifecycle and verification dates; structured controls with requirement levels (mandatory, recommended, technical, organisational). Imports from OSCAL catalogs (e.g. NIST SP 800-53, downloadable from NIST's official repository), CSV/JSON control tables (e.g. BIO2, licensed CIS Benchmarks) or framework documents. Licence-restricted content needs explicit confirmation and is never downloaded automatically.
- **Compliance-aware answers:** when compliance analysis applies, the current BIO2/NIST/CIS versions and organisation policies are searched and cited with control identifier, framework version, publisher and dates; control identifiers in answers are checked against retrieved controls.
- **Data-processing gating:** internal and confidential content is only embedded or sent to AI providers whose approval covers document content.
- **Cross-framework mapping foundations:** mappings record their origin (official with publisher reference, organisation, AI suggestion) and review status.

### Phase 3 — Intelligence

- **Monitored official feeds** (opt-in per source): Microsoft 365 Roadmap, Microsoft Security Response Center (CVRF), Microsoft Graph changelog, Entra / Intune / Defender XDR / Purview What's New (read through the Learn MCP server) and NIST OSCAL content releases.
- **Change detection and history:** every item keeps versions with field-level changes, removal tracking, and separate source dates (published, modified, planned) and Atlas365 dates (first/last seen).
- **Views:** Microsoft updates, security advisories, deprecations/retirements, framework updates, source health, matched to the configured knowledge domains.
- **Notifications** for critical advisories, new retirements, framework releases, status changes in your domains and source failures (none for the initial baseline).
- **AI impact assessments** grounded in the item itself, Microsoft Learn and compliance sources, stored and labelled as AI-generated.

## Quick start

### Option A — Docker Compose (PostgreSQL + pgvector, Redis, worker)

Requirements: Docker with Compose v2, Node.js 24+ (only for the setup script).

```bash
npm run setup                 # creates .env with a generated secrets key and DB password
docker compose up --build     # postgres, redis, migrate, api, worker, web
```

Open http://localhost:8080 (API docs at http://localhost:3000/api/docs). The stack runs with development authentication as an Administrator.

### Option B — Local Node.js without Docker

Requirements: Node.js 26 LTS (24.11+ works).

```bash
npm ci
npm run setup                 # .env defaults to the embedded PGlite database
npm run dev                   # builds packages, then runs API (port 3000) and web (port 5173)
```

Open http://localhost:5173. Data is stored in `.data/pglite`. The background worker needs PostgreSQL and Redis and is not started in this mode.

### Configure an AI provider

Atlas365 has no built-in model. As an administrator open **Settings → AI providers**:

1. Add a provider. Azure OpenAI: endpoint `https://<resource>.openai.azure.com`, authentication *API key* or *Microsoft Entra ID* (managed identity / `az login`; the identity needs *Cognitive Services OpenAI User*). Any OpenAI-compatible endpoint (OpenAI, Ollama, vLLM) works with type *OpenAI-compatible* — internal hosts must be listed in `OUTBOUND_PRIVATE_HOST_ALLOWLIST`.
2. Add a model with the **deployment name** and mark it as default.
3. Record **data-processing approval** once your organisation has approved sending prompts to this provider. Chat refuses unapproved providers. Attachments need a separate approval.
4. Use **Test connection**.

Alternatively set `AZURE_OPENAI_*` variables in `.env` to create the provider on first start (see `.env.example`).

Microsoft Learn is preconfigured (`https://learn.microsoft.com/api/mcp`); its tools are discovered automatically on first use or with **Settings → MCP servers → Test connection**.

### Add knowledge and frameworks (optional)

- **Semantic search:** add a model with purpose *embedding* (must return 1536 dimensions, e.g. `text-embedding-3-small`) and select it in **Settings → Application settings**. Without it, search is full-text only.
- **NIST SP 800-53:** **Compliance Center → Frameworks → New framework** (family *NIST*, licence *public*), then import a version with format *OSCAL catalog* and source URL `https://raw.githubusercontent.com/usnistgov/oscal-content/main/nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json`.
- **BIO2:** create a framework with family *BIO* and import the official publication as a document, or as a CSV control table exported from the official spreadsheet.
- **CIS Benchmarks:** licence *restricted*; import only documents your organisation is licensed to use.
- **Organisation policies / internal knowledge:** **Knowledge Center → Knowledge sources**, then upload documents.

## Repository layout

```text
apps/
  api/        NestJS REST + SSE API (auth, conversations, chat, admin, health)
  web/        React 19 + Fluent UI v9 SPA
  worker/     BullMQ worker (MCP health checks, retention)
packages/
  shared-types/       Zod API contract shared by API and web
  configuration/      environment validation and production safety rules
  security/           SSRF-guarded fetch, secret encryption, redaction, untrusted content
  database/           Drizzle schema, SQL migrations, seed, PostgreSQL/PGlite clients
  ai-providers/       provider abstraction, Azure OpenAI / OpenAI-compatible
  mcp-client/         generic MCP client (discovery, allowlist, pool, limits)
  source-connectors/  Microsoft Learn connector, evidence model
  ai-core/            research orchestrator, classification, citation validation
  knowledge-engine/   extraction, chunking, ingestion, versioning, hybrid search, website sync
  compliance-engine/  framework imports (OSCAL, CSV/JSON, documents), licence rules
  intelligence-engine/ official update feeds, change detection, notifications
infrastructure/docker  Dockerfile (api, worker, migrate, web targets), nginx config
infrastructure/kubernetes  Kustomize base manifests
infrastructure/terraform   Azure (Container Apps) and T Cloud Public (server + Docker Compose) deployments
tests/                 MCP / OpenAI test doubles, AI evaluation dataset and runner
docs/                  architecture, decisions (ADRs), development, security
```

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Build packages, then watch TypeScript and run API + web |
| `npm run build` | Build all packages, API, worker and web |
| `npm test` | All tests (packages, API integration, web) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run db:generate` | Generate a SQL migration after changing `packages/database/src/schema.ts` |
| `npm run db:migrate` | Apply migrations and seed reference data |
| `npm run openapi` | Export the OpenAPI document to `docs/api/openapi.json` |
| `npm run eval` | Run the AI evaluation set against a running API (`ATLAS_EVAL_API`) |

## Verification status

Verified in the development environment (Windows, Node.js 26.14):

- Build, lint and TypeScript checks for all workspaces.
- Automated tests: package unit tests, API integration tests (HTTP + SSE, PGlite, MCP and OpenAI-compatible test doubles), Entra token validation with locally signed tokens, web component tests.
- Live run against the real Microsoft Learn MCP server through the API: tool discovery, parallel searches, article fetch with section extraction, citations, invalid-citation removal, compliance sources reported unavailable.
- Live Phase 3 run: every monitored source synchronised through the API against the real feeds (2445 roadmap items in 3 s, Entra/Defender What's New via Learn MCP, Graph changelog, MSRC, NIST releases).
- Live Phase 2 run: the API downloaded the official NIST SP 800-53 5.2.0 OSCAL catalog, imported 1014 controls (182 withdrawn skipped), indexed them, and a question about MFA for privileged accounts was answered with IA-2(1), IA-5 and AC-2 cited next to live Microsoft Learn results.
- The production web build, and a full streamed answer through the Vite dev-server proxy (API on PGlite, real Microsoft Learn, OpenAI-compatible stub model).

Not verified yet:

- Generation with a real Azure OpenAI deployment (no credentials were available; the provider is exercised with an OpenAI-compatible test double that implements the same API).
- Docker images, Docker Compose and the GitLab pipeline (Docker was not available).
- Worker execution on real Redis/PostgreSQL (job logic is tested on PGlite; the API's in-process ingestion path is tested end to end).
- Embeddings from a real embedding deployment (tested with a deterministic OpenAI-compatible test double).
- Microsoft Entra sign-in in the browser against a real tenant.
- Visual rendering and interaction of the web UI in a browser (covered by component tests only).

## Documentation

- [Architecture overview](docs/architecture/overview.md) · [Database design](docs/architecture/database.md)
- [Security considerations](docs/security/security-considerations.md)
- [Architecture decision records](docs/decisions/README.md)
- [Roadmap and known limitations](docs/development/roadmap.md)
- [Testing and AI evaluation](docs/development/testing.md) · [Entra ID setup](docs/development/entra-id.md) · [Operations: backup, recovery, key rotation](docs/development/operations.md)
- [Kubernetes manifests](infrastructure/kubernetes/README.md) · [Terraform: Azure](infrastructure/terraform/README.md) · [Terraform: T Cloud Public](infrastructure/terraform/t-cloud-public/README.md)
- API reference: `/api/docs` (non-production) or `docs/api/openapi.json`
