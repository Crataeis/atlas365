# Architecture overview

Atlas365 is a source-grounded research assistant for Microsoft 365 engineers, architects and security specialists. It does not answer from model memory alone: every question goes through a controlled research pipeline that retrieves official documentation first, generates an answer from that evidence, and then checks the answer against what was actually retrieved.

## Components

```text
┌──────────────┐  HTTPS (SSE for answers)  ┌──────────────────────────────────────────────┐
│  apps/web    │ ────────────────────────▶ │ apps/api (NestJS)                            │
│  React 19    │                           │  auth guard → controllers → services          │
│  Fluent UI 9 │ ◀──────────────────────── │  ChatService ─▶ ResearchOrchestrator          │
└──────────────┘                           │        │             │            │          │
                                           │        ▼             ▼            ▼          │
                                           │  ai-providers   source-connectors  ai-core   │
                                           │  (Azure OpenAI, (Microsoft Learn   (pipeline, │
                                           │   OpenAI-compat) via mcp-client)   validation)│
                                           └──────┬───────────────┬────────────────┬──────┘
                                                  │               │                │
                                     Azure OpenAI / other   learn.microsoft.com   PostgreSQL + pgvector
                                     (outbound, guarded)    /api/mcp (guarded)    (Drizzle ORM)
                                                                                      ▲
                                           ┌──────────────────────────────┐           │
                                           │ apps/worker (BullMQ + Redis) │ ──────────┘
                                           │ MCP health, data retention   │
                                           └──────────────────────────────┘
```

| Package / app | Responsibility |
|---|---|
| `packages/shared-types` | Zod schemas and TypeScript types for the REST/SSE contract. Used by API (validation, OpenAPI) and web. |
| `packages/configuration` | Environment parsing and validation, including production safety rules (no development auth, no embedded DB, secrets key required). |
| `packages/security` | SSRF-guarded fetch (connect-time IP checks), AES-256-GCM secret encryption, credential redaction, untrusted-content fencing. |
| `packages/database` | Drizzle schema, SQL migrations, PostgreSQL and PGlite clients, idempotent reference-data seed. |
| `packages/ai-providers` | Provider abstraction (`ChatProvider`) with streaming and structured output. Azure OpenAI (v1 API, key or Entra ID) and OpenAI-compatible endpoints. |
| `packages/mcp-client` | Generic MCP client on the official SDK: Streamable HTTP/SSE transports, tool discovery, capability inference, tool allowlist, connection pool, size/time limits. |
| `packages/source-connectors` | Knowledge source connectors. Phase 1: Microsoft Learn (search, fetch, code samples) producing typed `Evidence`. |
| `packages/knowledge-engine` | Document extraction (PDF, Word, HTML, Markdown, text, JSON), normalisation, structure-aware chunking, versioned registration with content hashing, embeddings, hybrid search (full-text + pgvector + exact control ids), approved-website fetching with robots.txt. |
| `packages/compliance-engine` | Framework version import (OSCAL catalogs, CSV/JSON control tables, framework documents), licence enforcement, per-control chunking. |
| `packages/intelligence-engine` | Official feed connectors (Microsoft 365 Roadmap, MSRC CVRF, RSS, Learn What's New via MCP, GitHub releases), change detection with versioned items, lifecycle flags, notifications. |
| `packages/ai-core` | Research orchestrator: classification, source planning, retrieval, ranking, grounded generation, citation/link/control-ID validation, verification statuses. |
| `apps/api` | NestJS REST API, SSE streaming, authentication/RBAC, persistence, admin endpoints, OpenAPI. |
| `apps/web` | React + Fluent UI v9 single-page application. |
| `apps/worker` | Background jobs (BullMQ): document ingestion, scheduled website and intelligence synchronisation, MCP health checks, retention cleanup. |

Business logic lives in packages and services. Controllers only validate input and delegate; React components only render and call typed API hooks.

## Research pipeline

```text
User question
  │ 1. Safety: redact credentials (keys, tokens, connection strings) from question, history, attachments
  │ 2. Classification (model, structured JSON) + deterministic keyword domain matching; heuristic fallback
  │ 3. Source planning: Microsoft question → Microsoft Learn required
  │                     security / architecture / configuration → compliance sources required
  │ 4. Microsoft Learn: parallel searches (1–3 queries) → full article fetch for top result(s)
  │    → section extraction (headings kept with their content) → code samples when relevant
  │ 5. Compliance + organisation sources (when compliance analysis applies): current BIO2 / NIST / CIS
  │    framework versions and organisation policies via hybrid search; internal knowledge for technical
  │    questions. Availability = indexed content the chat provider is approved to receive.
  │ 6. Ranking: Learn results by question/query overlap and rank; up to 3 slots per other source
  │ 7. Grounded generation (streamed): base policy + profile instructions + source status
  │    + numbered evidence in <untrusted_source> blocks
  │ 8. Validation: invalid [n] removed, links not from sources removed, control IDs checked,
  │    statement coverage measured, per-source verification status computed
  ▼
Answer + citations + verification summary (persisted with the message)
```

Every `activity` event streamed to the browser is emitted around real work (a tool call, a DB check, the generation call). Nothing is simulated.

### Verification statuses (application logic)

| Status | Meaning (Microsoft Learn) |
|---|---|
| `verified` | Relevant documentation was retrieved and the answer cites it without invalid citations. |
| `partially_verified` | Retrieved, but some searches failed, invalid citations were removed, the answer does not cite it, or generation was stopped. |
| `source_unavailable` | Server disabled/not configured, tools not allowed, or every retrieval failed. The answer carries a notice. |
| `insufficient_evidence` | Retrieval succeeded but returned nothing relevant to the question. |
| `not_applicable` | The source was not needed for this question. |

Compliance sources (BIO2, NIST, CIS) and organisation policies follow the same rules: a framework family without an imported current version, or whose content the chat provider is not approved to receive, is `source_unavailable` whenever compliance analysis applies, and the answer says so. Internal knowledge is optional enrichment: without content it is `not_applicable`.

Framework evidence carries the control identifier, framework version, publisher, official source URL and publication date. Internal documents link to their page in the Knowledge Center (`/knowledge/documents/<id>`) or to the original web page.

### Citation system

Citations are created from retrieval results only. The model can reference them by number (`[1]`) but cannot create them. After generation:

- markers that do not match a provided source are removed and counted;
- links are kept only when they point to a retrieved source, to a URL contained in a retrieved source on the same host or a Microsoft domain, or to a URL the user wrote;
- framework identifiers (NIST 800-53/CSF, CIS, BIO, ISO 27001/2) not found in retrieved text are flagged;
- evidence coverage is reported as "X of Y statements cited" (no confidence percentages).

Each stored citation records title, publisher, URL, section, page/control/framework version (when present), publication/modification date (only when the source exposes it — Microsoft Learn MCP does not), retrieval timestamp, excerpt, tool and server.

## Streaming

`POST /api/conversations/:id/messages` returns `text/event-stream` with typed events (`run.started`, `classification`, `activity`, `evidence`, `delta`, `completed`, `error`). Validation and authorisation happen before the stream starts, so configuration errors return normal JSON errors. If the client disconnects, the run is cancelled and the partial answer is stored with status `stopped`.

## Multi-tenant readiness

Tenant integrations (Microsoft Graph, baseline drift) are not part of the MVP. They will be added as a separate package (`packages/tenant-connectors`) with read-only Graph permissions, invoked by the orchestrator as another knowledge source. Nothing in the knowledge or AI layers assumes a single tenant; the user model already stores the Entra tenant id.

## Observability

- Structured JSON logs (pino) with a correlation id per request (`x-correlation-id`), also stored on research runs and audit records.
- Optional OpenTelemetry tracing (HTTP, Express, PostgreSQL) when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
- Research runs store activities, classification, verification, token usage, estimated cost and duration; tool executions store status, duration, result count and response size.
- `/api/overview` shows component health and usage statistics (tokens, cost, failures, latency).
- Conversation content is never logged by default.
