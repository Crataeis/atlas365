# ADR 0003 — NestJS 12 API with a shared Zod contract

**Context.** The API needs dependency injection, guards, OpenAPI, and request validation; the web client needs the same types.

**Decision.** NestJS 12 (Express 5). All request/response shapes are Zod 4 schemas in `@atlas365/shared-types`. Controllers validate with `parseOrThrow(schema, body)` and pass the schema to `@Body({ schema })` / `@ApiOkResponse({ standardSchema })`, so Swagger 12 generates OpenAPI from the same schemas (Standard Schema support). `class-validator` DTOs are not used.

**Consequences.** One source of truth for validation, OpenAPI and frontend types. OpenAPI JSON is served at `/api/docs/openapi.json` outside production and can be exported with `npm run openapi`.
