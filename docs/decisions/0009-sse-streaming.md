# ADR 0009 — Server-Sent Events over POST

**Decision.** Answers stream as `text/event-stream` from the `POST` that sends the message (fetch + ReadableStream in the browser; EventSource cannot POST or send Authorization headers). Typed events are defined in the shared contract. Validation happens before the stream starts. Client disconnect aborts the run; the partial answer is stored as `stopped`. Keep-alive comments every 15 s; nginx proxies with buffering disabled.

**Alternatives.** WebSockets (bidirectional, not needed; harder through proxies), polling (latency).
