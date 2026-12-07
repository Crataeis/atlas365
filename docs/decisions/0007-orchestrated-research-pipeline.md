# ADR 0007 — Orchestrated research pipeline

**Context.** Answers must be grounded in official documentation, compliance relevance must be decided deliberately, and research activity shown to users must be real.

**Decision.** The orchestrator (`@atlas365/ai-core`) runs a fixed pipeline: classify (structured model call + deterministic domain keywords, heuristic fallback) → plan sources → retrieve (parallel Microsoft Learn searches, article fetch, section extraction) → check compliance sources → rank → generate with evidence → validate. The model does not call tools itself in Phase 1. Microsoft-related questions always trigger retrieval (application rule even if the model disagrees). Compliance analysis follows the profile (`auto`, `always`, `never`).

**Alternatives.** Free-form tool calling by the model: more flexible, but less predictable, harder to audit, and research indicators would depend on model behaviour.

**Consequences.** Predictable latency (one classification call + one generation call), complete traceability (activities, tool executions). Model-driven follow-up retrieval can be added later as an explicit, bounded step.
