# ADR 0012 — Phase-scoped schema

**Decision.** Only tables used by implemented features are migrated. Knowledge (documents, chunks, embeddings) and compliance (frameworks, versions, controls, mappings) tables are designed in `docs/architecture/database.md` and will be created with their features in Phase 2. The pgvector extension is enabled now.

**Consequences.** No unused tables that look like working features; embedding dimensions are chosen together with the embedding model.
