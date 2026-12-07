# Microsoft Entra ID configuration

Atlas365 uses two app registrations: one for the API (resource) and one for the web client (SPA). These steps use the Microsoft Entra admin center; the Terraform deployment (`infrastructure/terraform`) does not create them. After deploying, add its `web_url` output as a SPA redirect URI.

> Not verified end to end in this repository yet: API token validation is covered by automated tests with locally signed tokens; the SPA sign-in flow has not been run against a real tenant.

## 1. API app registration

1. **App registrations → New registration**: name `Atlas365 API`, single tenant.
2. **Expose an API**: set the Application ID URI (for example `api://atlas365-api`), add scope `access_as_user` (admins and users can consent).
3. **App roles** — create these roles (allowed member types: Users/Groups), the *Value* must match exactly:
   `Administrator`, `KnowledgeAdministrator`, `ComplianceAdministrator`, `Engineer`, `SecuritySpecialist`, `Reader`.
4. **Manifest**: set `"requestedAccessTokenVersion": 2`.
5. **Enterprise applications → Atlas365 API → Properties**: set *Assignment required* = Yes. Assign groups to roles under *Users and groups*. Consider PIM for groups for the Administrator role.

## 2. SPA app registration

1. New registration `Atlas365 Web`, single tenant, platform **Single-page application**, redirect URI `https://<your-host>/` (and `http://localhost:5173/` for development).
2. **API permissions → Add → My APIs → Atlas365 API → access_as_user**; grant admin consent.

## 3. Configuration

```dotenv
AUTH_MODE=entra
ENTRA_TENANT_ID=<tenant guid>
ENTRA_API_AUDIENCE=api://atlas365-api
ENTRA_API_SCOPE=api://atlas365-api/access_as_user
ENTRA_SPA_CLIENT_ID=<Atlas365 Web client id>
```

The API publishes the non-secret values at `GET /api/auth/config` for the web client. Users without one of the app roles receive 403.
