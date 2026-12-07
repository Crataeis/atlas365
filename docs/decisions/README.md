# Architecture decision records

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-monorepo-npm-workspaces.md) | Monorepo with npm workspaces, ESM, TypeScript project references | Accepted |
| [0002](0002-runtime-and-language-versions.md) | Node.js 26 LTS and TypeScript 6.0 | Accepted |
| [0003](0003-nestjs-with-zod-contract.md) | NestJS 12 API with a shared Zod contract | Accepted |
| [0004](0004-drizzle-postgres-pglite.md) | Drizzle ORM, PostgreSQL + pgvector, PGlite for development and tests | Accepted |
| [0005](0005-ai-provider-abstraction.md) | Provider abstraction on the Chat Completions API; Azure OpenAI v1 API | Accepted |
| [0006](0006-mcp-integration.md) | Generic MCP client with capability inference and tool allowlist | Accepted |
| [0007](0007-orchestrated-research-pipeline.md) | Orchestrated research pipeline instead of model-driven tool use | Accepted |
| [0008](0008-verification-by-application-logic.md) | Verification statuses and citation validation in application code | Accepted |
| [0009](0009-sse-streaming.md) | Server-Sent Events over POST for streaming answers | Accepted |
| [0010](0010-authentication.md) | Microsoft Entra ID bearer tokens; guarded development authentication | Accepted |
| [0011](0011-secrets.md) | Encrypted secrets in the database or environment references | Accepted |
| [0012](0012-phase-scoped-schema.md) | Create tables only when their feature is implemented (Phase 2 tables added in migration 0002) | Accepted |
| [0013](0013-knowledge-engine.md) | Knowledge engine: storage, structure-aware chunking, hybrid search, classification-gated embeddings | Accepted |
| [0014](0014-compliance-engine.md) | Compliance engine: structured imports, licence enforcement, mapping origins | Accepted |
| [0015](0015-intelligence-monitoring.md) | Intelligence monitoring: official feeds, opt-in sources, versioned change detection, notifications | Accepted |
| [0016](0016-azure-container-apps-deployment.md) | Azure deployment on Container Apps with Terraform; private data services; secrets via Key Vault and write-only arguments | Accepted |
| [0017](0017-t-cloud-public-deployment.md) | T Cloud Public deployment: one server with Docker Compose, managed PostgreSQL (pgvector) and Redis, verified TLS with platform CAs | Accepted |
| [0018](0018-s3-compatible-document-storage.md) | S3-compatible storage for original documents (OBS on T Cloud Public); stateless server | Accepted |
