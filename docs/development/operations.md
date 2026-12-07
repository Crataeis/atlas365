# Operations: backup, recovery and key management

## What must be backed up

| Data | Where | Why |
|---|---|---|
| PostgreSQL database | `atlas365` database | Conversations, citations, research traces, configuration, knowledge chunks and embeddings, frameworks, intelligence history, audit log. |
| Original documents | `STORAGE_DIR` volume (`document-storage` in Compose, `atlas365-documents` PVC in Kubernetes, the `documents` Azure Files share on Container Apps) or the S3-compatible bucket (`STORAGE_DRIVER=s3`; the OBS bucket on T Cloud Public) | Originals of uploaded documents, synchronised pages and framework imports (chunks can be rebuilt from them, originals cannot). |
| `ATLAS_SECRETS_KEY` | Secret manager | Without it, stored AI provider keys and MCP credentials cannot be decrypted. Store it separately from database backups. |

Redis holds only queues and rate-limit counters; it does not need a backup (pending jobs are re-created by re-indexing or the next scheduled sync).

## Backup

- PostgreSQL: use managed backups with point-in-time restore (Azure Database for PostgreSQL Flexible Server), or `pg_dump --format=custom --no-owner atlas365` on a schedule. The `vector` extension must be available on the restore target.
- Documents: snapshot the volume (Azure Files share snapshots) or copy `STORAGE_DIR` with the same schedule as the database. With S3 storage, enable bucket versioning (the T Cloud Public Terraform does) so deleted or overwritten objects can be restored, and add cross-region replication if you need a copy outside the region. Take the database backup first, then the files: a file without a database row is harmless; a row without its file makes that version's original unavailable (re-upload or delete it).
- Test a restore at least quarterly.

## Restore

1. Stop API and worker.
2. Restore the database (`pg_restore --clean --if-exists -d atlas365 backup.dump`) and the document volume (with S3 storage: restore the needed object versions).
3. Start the migration job/container (`node packages/database/dist/migrate-cli.js`): it applies any newer migrations and is idempotent.
4. Start API and worker with the same `ATLAS_SECRETS_KEY` that was active when the backup was taken.
5. Check `/api/health/ready`, the Overview page and **Knowledge Center → Ingestion history**; re-index failed documents if needed.

## Rotating `ATLAS_SECRETS_KEY`

1. Generate a new key: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
2. Stop API and worker.
3. Run once: `ATLAS_SECRETS_KEY_OLD=<current> ATLAS_SECRETS_KEY=<new> npm run rotate-secrets -w @atlas365/database` (in containers: `node packages/database/dist/rotate-secrets-cli.js`). All secrets are re-encrypted in one transaction; a wrong old key changes nothing.
4. Store the new key in the secret manager and start the services. On the Azure deployment: `az keyvault secret set --vault-name <key_vault_name> --name atlas-secrets-key --value <new>`, then restart the API and worker revisions (Terraform does not overwrite this secret).

## Changing the embedding model

Embeddings are bound to the model that produced them. After selecting a different embedding model in **Settings → Application settings**, re-index documents (Knowledge Center → document → Re-index). Until then, documents without embeddings for the new model are found by full-text search only.

## Monitoring checklist

- `/api/health/ready` (readiness) and `/api/health/live` (liveness).
- Overview page: AI provider, Microsoft Learn MCP and worker status; failed tool executions; citation validation failures; token use and estimated cost.
- Intelligence sources: last sync status and errors (failures also create a notification).
- Logs: structured JSON with `correlationId`; set `OTEL_EXPORTER_OTLP_ENDPOINT` for traces.
