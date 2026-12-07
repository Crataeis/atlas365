# ADR 0010 — Authentication

**Decision.** Production authentication is Microsoft Entra ID (OIDC/OAuth 2.0): the SPA signs in with MSAL (authorization code + PKCE) and calls the API with an access token for the API's scope; the API validates the token (JWKS, issuer, audience, tenant, scope, user token) and maps Entra app roles (`Administrator`, `KnowledgeAdministrator`, `ComplianceAdministrator`, `Engineer`, `SecuritySpecialist`, `Reader`) to permissions. No session cookies. Development authentication (fixed user and roles from configuration) exists for local work and is rejected at startup in production.

**Consequences.** Authorisation is enforced server-side on every route; role changes in Entra take effect with the next token. Access reviews and PIM for the Atlas365 admin role can be handled in Entra.
