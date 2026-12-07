# ADR 0008 — Verification by application logic

**Decision.** Source statuses (`verified`, `partially_verified`, `source_unavailable`, `insufficient_evidence`, `not_applicable`), flags and notices are computed from retrieval outcomes and post-generation validation, never taken from model output. Citations are numbered evidence objects created by the application; the model can only reference them. Invalid markers and unsupported links are removed from the stored answer; unverified framework identifiers are flagged; evidence coverage is reported as cited vs. uncited statements instead of a confidence percentage.

**Consequences.** Users see when an answer is not backed by official sources. The same logic runs for every provider.
