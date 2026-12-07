# Kubernetes

`base/` contains Kustomize manifests for API, worker, web, the migration Job, the shared document volume and a network policy. They follow the restricted Pod Security Standard (non-root, read-only root filesystem, dropped capabilities, seccomp).

> **Not verified:** no Kubernetes cluster was available during development. Render with `kubectl kustomize infrastructure/kubernetes/base` and validate with `kubectl apply --dry-run=server -k infrastructure/kubernetes/base` before use.

Before deploying:

1. Build and push the images (`.gitlab-ci.yml` does this on the default branch) and set the image names in `base/kustomization.yaml` (or an overlay).
2. Create the Secret `atlas365-secrets` from your secret manager with at least `ATLAS_SECRETS_KEY`, `DATABASE_URL`, `REDIS_URL` (and `AZURE_OPENAI_API_KEY` if you use env-referenced keys). Prefer workload identity for Azure OpenAI (provider auth type *Microsoft Entra ID*).
3. Set the Entra values and `WEB_ORIGINS` in `base/configmap.yaml` via an overlay.
4. Provide a ReadWriteMany storage class for `atlas365-documents` (e.g. Azure Files).
5. Run the `atlas365-migrate` Job before each rollout, then roll out API, worker and web. Expose `web` through your ingress controller with TLS.

With `REDIS_URL` set, rate limits are shared across API replicas and ingestion runs in the worker.
