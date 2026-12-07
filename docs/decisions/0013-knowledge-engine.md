# ADR 0013 — Knowledge engine: storage, chunking, hybrid search

**Context.** Uploaded documents, approved web pages and framework texts must be searchable with references back to the original (section, page, control), in Dutch and English, and must respect data-processing approvals.

**Decision.**
- Originals in object storage behind an `ObjectStorage` interface (filesystem and S3-compatible drivers, ADR 0018), normalised text and chunks in PostgreSQL.
- Extraction: PDF via unpdf (pdf.js; per page), Word via mammoth → HTML → Markdown, HTML via node-html-markdown (non-content elements removed), Markdown/text/JSON natively. Scanned PDFs (no text layer) are rejected; OCR is out of scope.
- Structure-aware chunking on headings with page ranges; framework content is chunked per control (known identifiers from the structured import, or identifier patterns for framework documents) so a control is never separated from its explanation or merged with another.
- Hybrid retrieval: PostgreSQL full-text search (English + Dutch stemming, exact control identifiers) and pgvector cosine similarity (HNSW), fused with reciprocal rank fusion; an exact control-identifier match leg ranks `IA-2(1)`-style queries first. Fixed 1536-dimension vectors.
- Embeddings are only created when the embedding provider is approved for the content classification (`public` → data-processing approval; `internal`/`confidential` → also document-content approval). Otherwise content is indexed for full-text search only and the ingestion history says so.
- Ingestion runs in the worker through BullMQ when Redis is configured, and in-process in the API otherwise (local development).

**Consequences.** Search works without any AI provider (full-text); semantic search improves recall when an approved embedding model is configured. Changing the embedding model requires re-indexing.
