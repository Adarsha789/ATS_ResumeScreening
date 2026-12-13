# Production roadmap (AWS)

Target: one EC2 t3.small (Ubuntu 24.04, x86, ap-south-1) running Docker Compose behind Cloudflare, with an S3 bucket,
ECR repo `ats-hire`, settings in SSM Parameter Store under `/ats/prod/NAME`, a server IAM role (S3/SSM/ECR) and a
GitHub OIDC deploy role. AWS resources are created by hand in the console; this repo only holds code and config.

Each phase is one branch and one PR.

| Phase | Scope | Status |
|---|---|---|
| 1 | Code hardening | Done (`phase-1-hardening`) |
| 2 | Docker: production image and compose stack | In review (PR #1); rebase onto Phase 1 before merging |

## Phase 1: Code hardening

- [x] Branding from env only (`BRAND_NAME` default "Quick Hire", `COMPANY_NAME` defaults to it, logo letters from `BRAND_MARK`). No hard-coded
      product or company names; Postgres DB/user defaults are `ats`, the image is `ats-hire`.
- [x] Rate-limit client IP: `TRUST_CLOUDFLARE=1` reads `CF-Connecting-IP`; otherwise `TRUSTED_PROXY_COUNT`
      (default 1) picks the `X-Forwarded-For` entry added by our own proxies. Client-sent values are ignored.
- [x] Optional private S3 media (`AWS_STORAGE_BUCKET_NAME`): instance-role credentials, no ACLs, `media/` prefix,
      no overwrites. Downloads keep their permission checks, then redirect to a 5-minute signed URL. Local disk
      otherwise. Tested with moto.
- [x] Optional Sentry (`SENTRY_DSN`): stack traces only; no user identity or IP, cookies, bodies, query strings,
      SQL parameters or local variables.
- [x] Admin at `ADMIN_URL`; every staff login needs a TOTP code (django-otp). `manage.py totp_enroll <email>`
      creates the device and prints its QR code.
- [x] `/healthz` checks the database and Redis (`{"ok", "db", "redis"}`, 503 on failure). Redis calls time out
      after 2 s.
- [x] `check --deploy --fail-level WARNING` is clean with production settings (tested). HTTPS redirect is on in
      secure mode with `/healthz` exempt; HSTS preload is opt-in (`DJANGO_HSTS_PRELOAD`).
- [x] Dependencies pinned with pip-tools (`requirements*.in` -> `requirements*.txt`); ruff + pre-commit (ruff,
      gitleaks); CI lints. gitleaks over the full history: no leaks.

### Settings to create in SSM for production (`/ats/prod/NAME`)

Secrets as SecureString: `DJANGO_SECRET_KEY`, `POSTGRES_PASSWORD`, `EMAIL_HOST_PASSWORD`, `SENTRY_DSN`, `ADMIN_URL`.

Plain String: `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `SITE_URL`, `DOMAIN`, `DJANGO_SECURE=1`,
`TRUST_CLOUDFLARE=1`, `AWS_STORAGE_BUCKET_NAME`, `AWS_S3_REGION_NAME=ap-south-1`, `BRAND_NAME`, `COMPANY_NAME`,
`SUPPORT_EMAIL`, `DEFAULT_FROM_EMAIL`, `EMAIL_HOST`, `EMAIL_HOST_USER`, `SENTRY_ENVIRONMENT`.

### Manual steps (Phase 1)

1. S3 bucket: Block Public Access on (all four), Object Ownership "Bucket owner enforced" (ACLs disabled), default
   encryption on. The server role needs `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on
   `arn:aws:s3:::BUCKET/media/*` **and** `s3:ListBucket` on `arn:aws:s3:::BUCKET` (you can limit it with an
   `s3:prefix` condition of `media/*`). Without ListBucket, S3 answers 403 instead of 404 for a missing key and
   every upload fails, because the app checks that a file name is free before writing.
2. Make `ADMIN_URL` unguessable (e.g. `manage-<random>/`).
3. After the first deploy: `createsuperuser`, then `totp_enroll <email>` on the server and scan the QR code.
   Don't paste the output anywhere; it is a login secret.
4. Developers: `pip install -r requirements-dev.txt && pre-commit install`.
