# Testing

```bash
npm test                       # all projects (packages, api, web)
npx vitest run --project packages
npx vitest run --project api
npx vitest run --project web
npm run lint && npm run typecheck
```

No external services are needed: tests use in-memory PGlite databases and controlled test doubles.

| Suite | What it covers |
|---|---|
| `packages/configuration` | Environment validation, production safety rules (dev auth, PGlite, secrets key, content logging). |
| `packages/security` | IP range classification, URL validation, connect-time DNS checks, AES-GCM secret box (AAD binding, tampering), credential redaction, untrusted-content fencing, injection signal detection. |
| `packages/database` | Migrations on an empty database (all tables, pgvector enabled, only `timestamptz`), idempotency, seed preserving admin edits, unique constraints. |
| `packages/mcp-client` | Capability inference, discovery and allowlist enforcement against an MCP test double built with the official SDK, response size limit, SSRF rejection, connection pooling. |
| `packages/source-connectors` | Markdown sectioning, relevance scoring, lifecycle/licensing flag detection, URL safety. |
| `packages/ai-core` | Citation/link/control-ID validation, coverage, heuristic and model classification (with fallback), orchestrator behaviour incl. adversarial prompt injection, unavailable sources, insufficient evidence, cancellation, provider failure. |
| `packages/knowledge-engine` | PDF (generated with pdf-lib) and Word (generated with docx) extraction with headings and pages, HTML/JSON conversion, rejection of unsupported/invalid content, chunking (controls never split or merged, Dutch detection, page ranges, size limits), ingestion with embeddings, duplicate detection, versioning/superseding, failure + retry, full-text-only indexing when embeddings are not permitted, hybrid search and filters, approved website fetching with robots.txt. |
| `packages/compliance-engine` | OSCAL parsing (canonical labels, parameters, enhancements, withdrawn controls), CSV/JSON tables (Dutch headers, semicolons, duplicates), import with per-control chunks, exact control-id search, version superseding, licence enforcement and confidential classification, framework documents with detected identifiers. |
| `apps/api` (knowledge integration) | Upload → ingestion → versions → original download → search; embeddings only after document-content approval; framework import incl. the `licenceConfirmed: "false"` regression and blocked downloads of restricted content; mappings with origins; compliance-grounded chat answers citing NIST controls and organisation policies; internal content withheld from unapproved providers; website sync with robots.txt; knowledge/compliance permissions. |
| `packages/intelligence-engine` | Parsers for the Roadmap API, RSS (fallback links, entities), GitHub releases, What's New pages (headings and bullets), MSRC CVRF (product filter, severity); baseline without notifications, field-level change history, removal/re-appearance, failure notification once, due-source scheduling. |
| `apps/api` (intelligence integration) | Seeded disabled sources, enable + sync through the API, items/filters, version history, dashboard summary, notifications read state, impact assessment citing the item and Microsoft Learn, failure reporting, permissions. |
| `apps/api` (integration) | Full chat pipeline over HTTP+SSE with fake MCP and fake OpenAI-compatible servers: provider approval gate, real activity events, citation validation, persistence, research-run traceability, Microsoft Learn failure disclosure, secret redaction, regeneration, stop, restart persistence, MCP discovery/allowlist, SSRF rejection, attachments. Entra token validation with locally signed JWTs, RBAC, audit of denials, per-user data isolation, input validation. |
| `apps/worker` | MCP health check status updates and retention cleanup. |
| `apps/web` | SSE parser, stream state, citation rendering, source panel, verification panel, permission-based navigation. |

## Test doubles

`tests/support/fake-mcp-server.ts` (official MCP SDK server with Learn-like tools plus a non-read-only tool that must stay blocked) and `tests/support/fake-openai-server.ts` (Chat Completions with structured output and SSE streaming, records every request).

## AI evaluation

`tests/ai-eval/dataset.json` contains representative and adversarial questions with automatic expectations. Against a running API with a real provider:

```bash
ATLAS_EVAL_API=http://localhost:3000/api npm run eval
```

The runner writes `tests/ai-eval/results/<timestamp>.{json,md}` with automatic checks (citation validity, invented links, Microsoft Learn consultation, compliance relevance, source status, compliance claims, key concepts, latency, tokens) and a review sheet for technical accuracy, completeness and freshness.
