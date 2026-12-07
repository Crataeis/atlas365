# ADR 0002 — Node.js 26 LTS and TypeScript 6.0

**Context.** Current stable versions were verified in December 2026: Node.js 26 is Active LTS; TypeScript 7.0 (native compiler) is the latest major, but typescript-eslint supports `<6.1` and `@nestjs/swagger` declares `typescript ^5.5 || ^6`.

**Decision.** Node.js 26 LTS (`engines >= 24.11`, Docker `node:26-alpine`). TypeScript `~6.0`. Latest majors elsewhere: NestJS 12, React 19.3, Vite 8, Vitest 5, Fluent UI 9.75, Zod 4, MCP SDK 1.32, Drizzle 0.45, openai 7.

**Consequences.** Move to TypeScript 7 once typescript-eslint and NestJS tooling support it (TS 7 emits decorator metadata correctly — verified).
