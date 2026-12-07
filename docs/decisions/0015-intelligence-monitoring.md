# ADR 0015 — Intelligence monitoring

**Context.** Administrators need to see Microsoft 365 changes, security advisories, retirements and framework releases, with history, without scraping sources that do not permit automated access and without tenant access (Message Center requires Microsoft Graph in a tenant, which is out of scope for the MVP).

**Decision.**
- Monitored sources are official, publicly published machine-readable feeds: the Microsoft 365 Roadmap API, the MSRC CVRF API (latest monthly documents, filtered by a configurable product pattern), the Microsoft Graph changelog RSS, Microsoft Learn "What's new" pages read through the Microsoft Learn MCP server, and NIST's OSCAL content releases on GitHub. Sources are seeded **disabled**; administrators opt in per source and set the interval.
- Item links use the source's own links; roadmap items use the deep-link format found in Microsoft's documentation (`roadmap?filters=&searchterms=<id>`); CVEs link to the MSRC update guide.
- Change detection hashes a normalised snapshot per item. Every change creates a new version with field-level `from → to` changes; items missing from complete feeds (roadmap, Learn pages) are marked removed, not deleted. Published/modified dates from the source are stored separately from first-seen/last-seen dates recorded by Atlas365.
- The first successful sync is a baseline and creates no notifications. Afterwards notifications are created for critical advisories, new retirements/deprecations, framework releases, status changes of items in configured knowledge domains, and source failures (once per failure streak).
- Impact assessments reuse the research orchestrator with a dedicated profile; the item itself is cited evidence next to Microsoft Learn and compliance sources, and the result is stored and labelled as AI-generated.
- Scheduled synchronisation runs in the worker (BullMQ); "Sync now" runs in the API.

**Consequences.** No tenant permissions are needed. Message Center and service health come with the Phase 5 read-only Graph integration. Deprecation detection is keyword based and can include API-level deprecations from the Graph changelog.
