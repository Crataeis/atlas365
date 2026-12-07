# ADR 0006 — Generic MCP client with capability inference and tool allowlist

**Context.** Microsoft Learn is consumed through its official MCP server; administrators will add more MCP servers. Tool names and capabilities must not be assumed.

**Decision.** `@atlas365/mcp-client` wraps the official MCP SDK (Streamable HTTP, SSE fallback). Tools are discovered with `tools/list`; a capability (`search`, `fetch`, `code-search`) is inferred only when the tool's input schema matches (single string `query` / `url` parameter). Connectors select tools by capability, never by name. A per-server allowlist is enforced in the client before any request. New tools are blocked by default; on the Microsoft Learn server, tools that declare `readOnlyHint: true` and match a capability are allowed automatically. Connections are pooled and keyed by configuration hash.

Verified against the live server (December 2026): `microsoft_docs_search`, `microsoft_docs_fetch`, `microsoft_code_sample_search`, all read-only. Search results contain title, URL and content but no publication dates.

**Consequences.** A changed tool schema disables the capability instead of silently breaking. Publication dates for Learn citations are shown as "not provided by source"; retrieval time is always recorded.
