# ADR 0001 — Monorepo with npm workspaces

**Context.** The platform has a web app, an API, a worker and shared libraries (contract, security, AI, MCP). They change together and share types.

**Decision.** One repository with npm workspaces (`apps/*`, `packages/*`), ES modules everywhere, TypeScript project references (`tsc -b tsconfig.build.json`) for backend packages, Vite for the web app. Packages expose `dist` to Node and a custom `@atlas365/source` export condition for the web build; tests alias packages to their sources.

**Alternatives.** pnpm/Turborepo (faster, but adds tooling; corepack is no longer bundled with Node 26), Nx (heavier). npm is available everywhere, including CI images.

**Consequences.** Simple onboarding (`npm ci`). Builds are incremental through project references. If build times grow, Turborepo can be added without restructuring.
