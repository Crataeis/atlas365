# ADR 0005 — AI provider abstraction

**Context.** Azure OpenAI first; OpenAI, Anthropic, Ollama, Gemini and other OpenAI-compatible endpoints later, without orchestrator changes.

**Decision.** `ChatProvider` interface (`streamChat`, `completeStructured`, `testConnection`) in `@atlas365/ai-providers`. The first implementation uses the official `openai` SDK against the Chat Completions API, which covers Azure OpenAI's v1 API (`https://<resource>.openai.azure.com/openai/v1/`, deployment name as model, API key or Entra ID token for scope `https://ai.azure.com/.default` — per Microsoft Learn guidance) and OpenAI-compatible servers. All provider HTTP traffic uses the SSRF-guarded fetch. Providers, models and costs are configured in the database by administrators.

**Consequences.** Adding a provider (e.g. Anthropic Messages API) means one class plus a factory case. Structured output uses JSON Schema (`strict`) when the model supports it and JSON mode + Zod validation otherwise.
