# ADR 0014 — Compliance engine: structured imports, licences, mappings

**Context.** Framework controls must never be invented, versions must not be hard-coded, licensed content (CIS, ISO) may only come from documents the organisation is entitled to use, and suggested mappings must never look official.

**Decision.**
- Frameworks and versions are data, managed by compliance administrators. Imports: OSCAL catalog JSON (e.g. NIST SP 800-53, verified with the official 5.2.0 catalog: 1014 active controls, 182 withdrawn controls skipped), CSV/JSON control tables (e.g. BIO2 exported from the official spreadsheet, licensed CIS Benchmark exports), or framework documents (identifiers detected from the text).
- Control identifiers always come from the source. The orchestrator checks identifiers in answers against retrieved evidence and flags the rest.
- Licence enforcement: `restricted` frameworks require an explicit licence confirmation per import and cannot be downloaded automatically; their content is classified `confidential`. Public frameworks may be downloaded from an official https URL by an administrator (no automatic crawling).
- The orchestrator consults the current version(s) of each framework family (BIO, NIST, CIS) when compliance analysis applies.
- Mappings carry an origin (`official` with a publisher reference, `organisation`, `suggested-ai`) and a review status. AI suggestions are a separate origin and are not generated yet.

**Consequences.** No framework content ships with the product; each deployment imports what it is entitled to. Compliance statements in answers are only grounded when the relevant framework has been imported.
