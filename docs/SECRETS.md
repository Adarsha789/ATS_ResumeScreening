# Settings and secrets

Production settings live in SSM Parameter Store in **ap-southeast-2**, one parameter per setting, named
`/ats/prod/NAME`. `deploy/server/fetch-env.sh` reads them all (with decryption) through the instance role and writes
`/opt/ats/app/.env` (mode 600), then appends `/opt/ats/image.env`. Nothing secret is in the repo, the image or
GitHub. What each setting does is in [`.env.example`](../.env.example).

Rules for values: no single quote and no line break (`fetch-env.sh` refuses them; values are written single-quoted so
Compose takes them literally, `$` included). Never paste a value into a chat, an issue, a PR or a log.

## Parameters

SecureString uses the AWS managed key `aws/ssm`; reading it needs no extra KMS permission.

| Parameter | Type | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | SecureString | letters and digits only (it goes inside the database URL) |
| `ADMIN_URL` | SecureString | unguessable admin path, e.g. `manage-<random>`; not a credential, but kept out of sight |
| `DOMAIN` | String | the host name Caddy serves |
| `SITE_URL` | String | `https://<domain>`; https turns on secure cookies and HSTS |
| `POSTGRES_DB` | String | `ats` |
| `POSTGRES_USER` | String | `ats` |
| `BRAND_NAME` | String | `IQ Hire` |
| `COMPANY_NAME` | String | `Unreal IQ Solutions` |
| `BRAND_MARK` | String | `IQ` (logo letters) |
| `SUPPORT_EMAIL` | String | shown on the site |
| `DEFAULT_FROM_EMAIL` | String | sender of password-reset emails |
| `ENABLE_SEMANTIC` | String | `1` uses the embedding model |
| `WORKER_CONCURRENCY` | String | scoring jobs at once; `1` on a 2 GB server |
| `AWS_STORAGE_BUCKET_NAME` | String | the private media bucket; backups go to `backups/db/` in it. Read from `.env`, never hard-coded |
| `AWS_S3_REGION_NAME` | String | `ap-southeast-2` |
| `SENTRY_ENVIRONMENT` | String | `production` |

Optional, to add later (without them password-reset emails are only logged, and Sentry is off):

| Parameter | Type | Notes |
|---|---|---|
| `SMTP_HOST` | SecureString | |
| `SMTP_PORT` | SecureString | `587` (STARTTLS) or `465` (TLS) |
| `SMTP_USER` | SecureString | |
| `SMTP_PASSWORD` | SecureString | |
| `SENTRY_DSN` | SecureString | |

Not in SSM: `TRUST_CLOUDFLARE`, `DATABASE_URL`, `REDIS_URL` and `MEDIA_ROOT` are set by `docker-compose.prod.yml`;
`ECR_IMAGE` and `IMAGE_TAG` come from `/opt/ats/image.env`, written by `deploy.sh`. There are no AWS access keys
anywhere: the app, the AWS CLI and Docker's log driver use the instance role.

## Add or change a parameter

1. AWS console → Systems Manager → Parameter Store (region ap-southeast-2) → create or edit `/ats/prod/NAME`
   (type as above).
2. On the server apply it: `/opt/ats/app/deploy/server/deploy.sh "$(sed -n 's/^IMAGE_TAG=//p' /opt/ats/image.env)"`
   (renders `.env` again; Compose recreates the containers whose settings changed).

## Rotate

| Secret | How |
|---|---|
| `POSTGRES_PASSWORD` | Postgres reads it only when the database is first created, so change the role first: `dc exec db psql -U ats -d ats -c '\password ats'` (prompts; nothing in the shell history). Then set the same value in SSM and apply (above). Until you apply, `web` and `worker` keep their open connections; new ones fail, so do both steps together. |
| `ADMIN_URL` | New value in SSM, apply. Bookmarks to the old path stop working. |
| `SMTP_PASSWORD` (and user) | Create a new credential at the mail provider, set it in SSM, apply, send a test reset, then delete the old credential. |
| `SENTRY_DSN` | Sentry → project settings → Client Keys: create a key, set it in SSM, apply, then disable the old key. |
| Admin TOTP | Per staff user, on the server: `dc run --rm web totp-enroll <email> --replace` and scan the new QR code. The QR code is a login secret: don't screenshot or paste it. |
| User sessions | `dc exec db psql -U ats -d ats -c 'delete from sessions'` signs everyone out. |

After a suspected leak rotate all of the above, and check CloudTrail for the instance role.
