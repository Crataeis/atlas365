# Database design

PostgreSQL 17 with pgvector. Schema in `packages/database/src/schema.ts` (Drizzle ORM), migrations in `packages/database/drizzle/` (generated SQL, committed). Local development and tests can use PGlite (PostgreSQL compiled to WebAssembly, with pgvector); production must use PostgreSQL.

## Conventions

- UUID primary keys (`gen_random_uuid()`), `timestamptz` for every timestamp (asserted by a migration test), UTC.
- Foreign keys everywhere, `ON DELETE CASCADE` for owned data (conversation → messages → citations), `SET NULL` for references that must survive deletion (audit actor, model used by a message).
- Secrets only in `*_encrypted` columns, encrypted with AES-256-GCM and bound to row and column (`ai_providers:<id>:api_key`).
- Retrieved evidence is copied into `message_citations`, so historical answers keep their exact sources even when documentation changes later.
- Multi-row writes (message + run creation, outcome persistence, discovery) run in transactions.

## Phase 1 tables

| Table | Purpose |
|---|---|
| `users` | Identities seen by the API (`auth_provider`, `tenant_id`, `subject` = Entra object id). Unique per provider/tenant/subject. |
| `roles`, `user_roles` | Application roles and a snapshot of each user's roles at last sign-in (Entra app roles are the source of truth). |
| `conversations` | Owned by a user; current profile and model. Index on `(owner_id, updated_at)`. |
| `messages` | User and assistant messages with status (`complete`, `streaming`, `stopped`, `error`), verification summary (JSONB) and `superseded_at` for regenerated answers. Ordered by a `bigserial` sequence. |
| `message_attachments` | Text attachments (validated UTF-8, SHA-256, size) linked to the message that used them. |
| `message_citations` | Numbered evidence per assistant message, with `cited` flag and link to the tool execution that produced it. |
| `research_runs` | One per answer: classification, activities, verification, tokens, estimated cost, correlation id, duration. |
| `tool_executions` | Every MCP tool call: server, tool, arguments, status (`succeeded`, `failed`, `blocked`), duration, result count, bytes, error. |
| `ai_providers`, `ai_models` | Provider endpoint/auth (key encrypted or env-var reference), data-processing approval (who/when/notes), attachment permission; deployments with costs and a single default (partial unique index). |
| `assistant_profiles` | Operating modes as instruction profiles (compliance analysis mode, evidence limits, language, default model). |
| `mcp_servers`, `mcp_tools` | Configured MCP servers (endpoint, transport, auth, limits, status, last successful connection) and discovered tools (schema, inferred capability, read-only hint, `allowed`). Only one `microsoft-learn` server (partial unique index). |
| `knowledge_domains` | Configurable Microsoft 365 product areas with keywords used for classification. |
| `audit_logs` | Append-only security audit trail with correlation id. |
| `application_settings` | One JSON document (retention, redaction, default profile). |

The `vector` extension is enabled by the first migration so every environment proves pgvector is available before Phase 2 depends on it.

## Phase 2 tables (migration `0002_knowledge_and_compliance`)

| Table | Purpose |
|---|---|
| `knowledge_sources` | Upload or website sources with category (`internal-knowledge`, `organisation-policy`, `compliance-framework`), data classification, approved website URLs, sync interval and status, licence notes. Framework content lives in a source linked to its framework (`framework_id`). |
| `documents` | One per original (file name or page URL) within a source; classification, status, `current_version_id`, optional `framework_version_id`. Unique per source + URI. |
| `document_versions` | Immutable versions: SHA-256 content hash (unique per document → duplicate detection), storage key of the original, normalised text, extracted metadata, page count, status, attempts, error, embedding model, published/effective/modified/retrieved/indexed/superseded timestamps. Superseded versions are retained. |
| `document_chunks` | Structure-aware chunks: heading path, page range, control identifier, language, text; `tsv` is a generated `tsvector` (control id weighted A, headings B, text C; Dutch or English stemming per chunk) with a GIN index. |
| `document_embeddings` | `vector(1536)` per chunk and embedding model, HNSW index with cosine distance. |
| `sync_history` | Every ingestion / synchronisation attempt (trigger, status, stats, detail, error). |
| `compliance_frameworks` | Framework metadata: key, publisher, family (`bio`, `nist`, `cis`, `iso`, …), official source, licence type (`public`, `open-licence`, `restricted`) and notes. |
| `framework_versions` | Version, publication and effective dates, lifecycle status (`draft`, `current`, `superseded`, `withdrawn`), official source, last verified, import format, importer, linked document, previous version. Importing a new current version supersedes the previous one. |
| `compliance_controls` | Control identifier (from the source, never generated), parent, title, description, requirement, recommendation, implementation guidance, applicability, requirement level (`mandatory`, `recommended`, `technical`, `organisational`, `informative`), related products, source location, last verified. Unique per version + identifier. |
| `control_mappings` | Cross-framework mappings with relationship, **origin** (`official`, `organisation`, `suggested-ai`), review status, rationale, publisher reference and reviewer. |

Separation of data: originals are in object storage (`STORAGE_DIR` or an S3-compatible bucket), normalised text in `document_versions`, chunks and embeddings in their own tables, structured controls in `compliance_controls`. No generated summaries are stored.

`documents.framework_version_id`, `knowledge_sources.framework_id` and `framework_versions.previous_version_id` are plain references (no foreign key) to avoid circular constraints; the services keep them consistent and clean them up on deletion.

### Embedding dimensions

The vector index has a fixed size of 1536 dimensions (ADR 0013). Embedding models must produce 1536-dimensional vectors (for example `text-embedding-3-small` or `text-embedding-3-large` with `dimensions: 1536`). Embeddings record the model that produced them; search only compares vectors of the configured model, and changing the model requires re-indexing.

## Phase 3 tables (migration `0003_intelligence`)

| Table | Purpose |
|---|---|
| `intelligence_sources` | Monitored feeds (kind, official endpoint, category, config, enabled, interval, last sync status/error, baseline timestamp). Seeded disabled. |
| `intelligence_items` | Current state per feed item (unique per source + external id): title, summary, link, products, matched knowledge domains, status, release phases, severity, flags, source dates (published, modified, planned) and Atlas365 dates (first seen, last seen, last changed, removed), content hash and version. |
| `intelligence_item_versions` | Every observed version with a snapshot and field-level changes. |
| `impact_assessments` | AI-generated assessments per item version with citations and verification. |
| `notifications`, `notification_reads` | Broadcast notifications and per-user read state. |

## Retention

The worker applies `application_settings`:
- `conversationRetentionDays` (default: keep) deletes conversations not updated within the period (cascade to messages, citations, attachments, runs);
- `researchRunRetentionDays` (default 365) deletes run telemetry and tool executions;
- `auditLogRetentionDays` (default 730).
