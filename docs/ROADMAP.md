# Production roadmap (AWS)

Target: one EC2 t3.small (Ubuntu 24.04, x86, **ap-southeast-2**, Sydney) running Docker Compose behind Cloudflare, with
an S3 bucket, settings in SSM Parameter Store under `/ats/prod/NAME`, CloudWatch Logs (`/ats/prod`) and a server IAM
role (SSM/S3/CloudWatch Logs). Images are published to GHCR (`ghcr.io/adarsha789/ats-hire`, public) and the server
pulls new releases; GitHub holds no AWS credentials. AWS resources are created by hand in the console; this repo only
holds code and config.

Changed in Phase 5: the account is on the AWS Free plan, which is locked to ap-southeast-2 and blocks IAM OIDC
identity providers, so the earlier plan (ap-south-1, ECR, a GitHub OIDC deploy role) was dropped. Older phases below
still mention it. Why, and what replaces it: [SECURITY.md](SECURITY.md). Operations: [RUNBOOK.md](RUNBOOK.md).
Settings: [SECRETS.md](SECRETS.md).

Each phase is one branch and one PR.

| Phase | Scope | Status |
|---|---|---|
| 1 | Code hardening | Done (`phase-1-hardening`) |
| 2 | Docker: production image and compose stack | Done (`phase-2-docker`; redone for Next.js in `phase-2-nextjs-docker`) |
| 3a | Next.js move: TypeScript matching engine with parity tests | Done (`phase-3a-engine-ts`) |
| 3b | Next.js move: the app (pages, auth, recruiter/candidate flows, admin, S3, Sentry) | Done (`phase-3b-nextjs`) |
| 3c | Next.js move: Docker/CI/docs switch-over, delete Django and Python | Done (`phase-3c-switch-over`) |
| 4 | CI hardening: least privilege, caches, coverage, security scans, Dependabot | Done (`phase-4-ci-hardening`) |
| 5 | Server scripts and ops docs: pull-based deploy, rollback, CloudWatch logs, backups, runbook | Done (`phase-5-server-ops`) |
| 6 | CD without AWS credentials: Deploy workflow publishes to GHCR after approval, the server pulls | Done (`phase-6-ghcr-deploy`) |

## Phase 1: Code hardening

- [x] Branding from env only (defaults: `BRAND_NAME` "IQ Hire", `COMPANY_NAME` "Unreal IQ Solutions", `BRAND_MARK` "IQ"). No hard-coded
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

The current list, with types and rotation, is in [SECRETS.md](SECRETS.md) (since Phase 5; region ap-southeast-2).
The list as of Phase 3c:

Secrets as SecureString: `POSTGRES_PASSWORD` (letters and digits only: it goes inside the database URL),
`SMTP_PASSWORD`, `SENTRY_DSN`, `ADMIN_URL`.

Plain String: `SITE_URL` (`https://your.domain`; https turns on secure cookies and HSTS), `DOMAIN`,
`AWS_STORAGE_BUCKET_NAME`, `AWS_S3_REGION_NAME=ap-south-1`, `BRAND_NAME`, `COMPANY_NAME`, `BRAND_MARK`,
`SUPPORT_EMAIL`, `DEFAULT_FROM_EMAIL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SENTRY_ENVIRONMENT`.

### Manual steps (Phase 1)

1. S3 bucket: Block Public Access on (all four), Object Ownership "Bucket owner enforced" (ACLs disabled), default
   encryption on. The server role needs `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on
   `arn:aws:s3:::BUCKET/media/*` **and** `s3:ListBucket` on `arn:aws:s3:::BUCKET` (you can limit it with an
   `s3:prefix` condition of `media/*`). Without ListBucket, S3 answers 403 instead of 404 for a missing key and
   every upload fails, because the app checks that a file name is free before writing.
2. Make `ADMIN_URL` unguessable (e.g. `manage-<random>/`).
3. After the first deploy, on the server: `docker compose -f docker-compose.prod.yml run --rm web create-admin <email>`,
   then `... run --rm web totp-enroll <email>` and scan the QR code. Don't paste the output anywhere; it is a
   login secret. (Updated in 3c; these were `createsuperuser` and `totp_enroll`.)
4. Developers: Node 22, `npm ci`; optionally `pre-commit install` for the gitleaks hook.

## Phase 2: Docker

First built for Django; after the move to Next.js (Phase 3) the image and stacks were rebuilt and re-checked.

- [x] Multi-stage `Dockerfile` on Node 22 (base image pinned by digest): Next.js standalone server plus the worker
      and CLI bundled into `dist/`, non-root `node` user, `HEALTHCHECK` on `/healthz`, embedding model baked in
      (CI checks it loads with networking off). Image is about 527 MB. Everything in it is free and open source.
- [x] `/healthz` is answered by the app itself (no host check), queries Postgres and pings Redis.
- [x] `docker-compose.yml` is the local stack (builds the image, Caddy on :8080) with the same pinned Postgres,
      Redis and Caddy versions as production. The worker waits for a healthy web (which runs the migrations) and
      has a heartbeat healthcheck.
- [x] `docker-compose.prod.yml` for 2 GB: web/worker run `${ECR_IMAGE}:${IMAGE_TAG}` (no build), memory limits,
      `WORKER_CONCURRENCY` (default 1), healthchecks and `restart: unless-stopped` on every service, log rotation,
      only Caddy publishes 80/443. Validated with `docker compose config`.
- [x] `docker/Caddyfile.prod`: trusts Cloudflare IP ranges, reads `CF-Connecting-IP`, and overwrites both
      `CF-Connecting-IP` and `X-Forwarded-For` with the verified client IP. The prod compose file sets
      `TRUST_CLOUDFLARE=1` to match. Both Caddyfiles pass `caddy validate`.
- [x] `Makefile`: `install`, `dev`, `test`, `e2e`, `lint`, `up`, `down`, `logs` (`PROD=1` for the prod file).
- [x] Local Docker moved over: the Django containers, volumes and images are removed (the old database was dumped
      to `.data/backups/` first; it held one account and no jobs) and `.env` uses the new setting names.

Memory budget (limits; measured locally in brackets, idle → after scoring six resumes and a resume check, which
loads the model): caddy 128 MB [11], redis 128 MB [6], postgres 384 MB [57 → 66], web 768 MB [69 → 331],
worker 640 MB [278]. The worker loads the model at start; the web loads it on first use.

### Manual steps on the server (Phase 2)

1. Add a 2 GB swap file (the limits add up to about 2 GB, so swap absorbs spikes).
2. Cloudflare: proxied DNS record for the domain, SSL/TLS mode "Full (strict)".
3. EC2 security group: allow 80 and 443 in (ideally only from Cloudflare ranges) and SSH from your IP only.
4. Check https://www.cloudflare.com/ips/ now and then; update `docker/Caddyfile.prod` if the ranges change.

## Phase 3: Move from Django to Next.js

Three PRs, merged in order, so `main` works after each one.

### 3a: TypeScript engine

- [x] `src/engine/` ports `engine/` module by module with no framework imports (ESLint enforces it).
      `py.ts` reproduces Python's text semantics: Unicode `\w \d \s \b`, `split/strip/splitlines`,
      round-half-even, Devanagari digits.
- [x] Embeddings: the same Qdrant `bge-small-en-v1.5` ONNX file the Python engine used, through
      transformers.js (CLS pooling). Vectors agree to 3e-5.
- [x] Parity baseline `tests/parity/golden.json`, recorded from the Python engine over 9 text fixtures plus
      PDF/DOCX copies. Every step matches exactly; all 24 semantic scores are identical (requirement scores
      within 0.001). The only accepted difference is which owned skill is named as "via" for an implied
      skill, which was random in Python; a test checks the TypeScript choice is always valid.
- [x] CI job: type-check, ESLint, Vitest (including the semantic test with a cached model).
- Local Node 22 is needed (`node --version`); the Django app is unchanged in this PR.

### 3b: Next.js app

The Next.js 16 app lives beside Django in this PR; nothing is deployed from it until 3c switches the Docker
image over. Every page, form and rule of the Django app is ported.

- [x] Stack: Next.js 16 App Router (server components, server actions that also work without JavaScript),
      Drizzle ORM on PostgreSQL (`drizzle/` migrations), BullMQ on Redis for scoring (inline without
      `REDIS_URL`), S3 through the AWS SDK, optional Sentry, nodemailer for SMTP.
      Changes from the plan: Drizzle instead of Prisma (no binary engine, smaller image) and our own
      sessions instead of Auth.js (email + password only, so a sessions table and an httpOnly cookie are
      simpler and easier to audit). Passwords use scrypt.
- [x] Local development needs no services: `DATABASE_URL` defaults to `pglite://.data/pglite`, an embedded
      Postgres. The old SQLite data is not carried over.
- [x] Public site, SEO (canonical links, JSON-LD, robots.txt, sitemaps, city pages), resume checker, apply
      flow, job seeker area, recruiter dashboard, pipeline, bulk upload, weights, CSV export, notes, stages,
      blind screening, tenancy checks, permission-checked resume downloads (signed S3 redirect or local file).
- [x] Security: CSP with a per-request nonce, HSTS on https, same-origin checks on route handlers, rate limits
      (Redis or in-memory) keyed on the proxy-verified client IP, flash messages in a short-lived cookie.
- [x] Admin at `/${ADMIN_URL}/` only (the internal path 404s), staff + password + authenticator code with replay
      protection. `npm run admin:create -- <email>` and `npm run totp:enroll -- <email>` replace
      `createsuperuser` and `totp_enroll`.
- [x] `/healthz` checks Postgres and Redis.
- [x] Tests: the Django web and hardening tests are ported to Vitest against an in-memory Postgres
      (`tests/server/`), plus end-to-end tests that build the app, run it on Postgres and drive it over HTTP
      like a browser without JavaScript (`npm run test:e2e`, a CI job with a Postgres service).
- Found while testing: in Next 16.5 a form whose server action is bound to an argument and used with
  `useActionState` never answers when submitted without JavaScript, so ids travel in hidden fields.

### 3c: Switch-over

- [x] `Dockerfile` builds the Next.js app on Node 22 (pinned by digest): standalone server, worker and CLI bundled
      with esbuild into `dist/`, the embedding model baked in (CI proves it loads with networking off), ONNX
      runtime trimmed to CPU linux/x64. Non-root `node` user, `HEALTHCHECK` on `/healthz`. Image is about 527 MB.
- [x] `docker/entrypoint.sh`: `web` (migrate with retries, then serve on :3000), `worker`, `migrate`,
      `create-admin`, `totp-enroll`. Compose files build `DATABASE_URL` from `POSTGRES_*`; the worker waits for a
      healthy web (migrations) and has a heartbeat healthcheck; `WORKER_CONCURRENCY` replaces the Gunicorn and
      Celery counts. Caddy proxies to `web:3000`.
- [x] Tested locally: the full compose stack through Caddy (sign-up, job, bulk upload scored by the worker with
      the embedding model, admin routing, `create-admin` and `totp-enroll` containers).
- [x] CI: Node checks, end-to-end tests on Postgres, image build. The Python job is gone.
- [x] Django, the Python engine, templates, static files, requirements and ruff are deleted. The parity baseline
      `tests/parity/golden.json` stays as the record of the Python engine's behaviour.

### Manual steps (Phase 3c)

1. SSM `/ats/prod/*`: delete `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`,
   `DJANGO_SECURE`, `DJANGO_HSTS_PRELOAD`, `DJANGO_DEBUG`, `EMAIL_BACKEND`, `EMAIL_USE_TLS`, `GUNICORN_*`,
   `CELERY_CONCURRENCY` if you created them. Rename `EMAIL_HOST` → `SMTP_HOST`, `EMAIL_PORT` → `SMTP_PORT`,
   `EMAIL_HOST_USER` → `SMTP_USER`, `EMAIL_HOST_PASSWORD` → `SMTP_PASSWORD`. Make sure `SITE_URL` starts with
   `https://` and `POSTGRES_PASSWORD` has only letters and digits.
2. `ADMIN_URL` no longer needs a trailing slash (`manage-7f3k9` and `manage-7f3k9/` both work).
3. The S3 role no longer needs `s3:ListBucket` (file names are random, so nothing checks for a free name);
   keeping it is harmless.
4. Nothing was deployed from Django, so there is no data to move. On a machine that ran the old local stack,
   the Postgres volume still holds the old Django tables next to the new ones; `docker compose down -v` starts
   clean.

## Phase 4: CI hardening

- [x] Workflow-wide `permissions: contents: read`; only `docker` and `codeql` get `security-events: write`.
      Concurrency cancels outdated runs on the same branch. Runs on pull requests and on pushes to `main`
      (no more double runs per PR).
- [x] Every action pinned to a commit SHA (version in a comment); the gitleaks image pinned by digest.
      Dependabot keeps the pins current.
- [x] Caches: npm, `.next/cache` for the e2e build, Docker layers through buildx `type=gha` (a re-run of the
      `docker` job drops from about 225 s to 70 s).
- [x] Coverage with `@vitest/coverage-v8` (`npm run test:coverage`): table in the `test` job summary, HTML and JSON
      report as the `coverage` artifact. No threshold yet (about 75% of lines today).
- [x] Security jobs: `audit` (`npm audit --omit=dev --audit-level=high`), `gitleaks` (the whole history; the one
      known false positive, the public RFC 6238 test secret, is allowed by fingerprint in `.gitleaksignore`),
      Trivy in `docker` (all findings to the Security tab as SARIF; fails on fixable HIGH/CRITICAL), `codeql`
      (javascript-typescript, no findings).
- [x] Image fixes found by Trivy: the runtime stage applies Debian security updates and removes npm, corepack and
      yarn (never used at runtime). Image is about 553 MB.
- [x] `.npmrc` skips onnxruntime-node's GPU download during install (a nuget.org timeout broke CI once; the app is
      CPU only).
- [x] `.github/dependabot.yml`: weekly npm (minor and patch grouped), docker, docker-compose and github-actions.
- [x] Follow-up: the buildx layer cache kept the `apt-get upgrade` layer from the first build, so a Debian security
      fix published later (shadow-utils `login`/`passwd`, CVE-2026-150246) never got in and the Trivy gate failed.
      The runtime stage now takes an `APT_REFRESH` build arg; CI passes the ISO week, so the layer is rebuilt at
      least weekly. Images built outside CI should pass `--build-arg APT_REFRESH=$(date -u +%G-W%V)` (or
      `--no-cache`) for the same effect.
- [x] Dependabot ignores TypeScript majors (typescript-eslint supports `typescript <6.1.0`; TypeScript 7 fails
      `npm ci` with ERESOLVE) and Postgres majors (need a dump and restore, below). Remove the TypeScript rule once
      typescript-eslint supports 7.

### Branch ruleset for `main` (Settings → Rules → Rulesets → New branch ruleset)

- Name: `main`. Enforcement status: **Active**. Bypass list: empty.
- Target branches: **Include default branch**.
- Rules to turn on:
  - **Restrict deletions**.
  - **Block force pushes**.
  - **Require a pull request before merging**: required approvals 0 (solo developer; raise to 1 when someone
    else can review), dismiss stale approvals on new commits, require conversation resolution.
  - **Require status checks to pass**, with **Require branches to be up to date before merging**. Add these
    checks by name, each from the source **GitHub Actions**: `test`, `e2e`, `docker`, `audit`, `gitleaks`,
    `codeql`.
  - Optional: **Require linear history** (then merge with squash or rebase), **Require code scanning results**
    (tools CodeQL and Trivy; alerts: errors / security alerts: high or higher).
- The check names only appear in the picker after they have run once on a branch, which they now have.

### Manual steps (Phase 4)

1. Create the ruleset above.
2. Settings → Code security: turn on Dependabot alerts, Dependabot security updates, secret scanning and push
   protection (free for public repositories). Code scanning is already fed by the `codeql` and `docker` jobs.
3. Dependabot PRs run the same checks; merge them when green.

### Postgres major upgrade (by hand, when wanted)

The data directory of one Postgres major cannot be opened by the next, so changing the `db` image tag from 16 to a
newer major on an existing `pgdata` volume fails to start. On the server:

1. Take a dump while 16 is still running:
   `docker compose -f docker-compose.prod.yml exec -T db pg_dumpall -U "$POSTGRES_USER" > pg16.sql`, and copy it
   off the host (S3) before going further.
2. Stop the stack, then move the old volume aside rather than deleting it (rename it, or keep an EBS snapshot).
3. Change the `db` image tag in `docker-compose.prod.yml`, `docker-compose.yml` and the `e2e` service in
   `.github/workflows/ci.yml` in one PR. From Postgres 18 the official image keeps its data in
   `/var/lib/postgresql/<major>/docker`, so mount the volume at `/var/lib/postgresql` instead of
   `/var/lib/postgresql/data`.
4. Start only `db` on the new empty volume, restore with
   `docker compose -f docker-compose.prod.yml exec -T db psql -U "$POSTGRES_USER" -d postgres < pg16.sql`, then
   start the rest; `web` runs the migrations, and `/healthz` should report the database as up.

## Phase 5: Server scripts and ops docs

Pull-based deploy for the Free plan (no OIDC, no AWS credentials in GitHub). Everything is in `deploy/server/`.

- [x] `fetch-env.sh`: SSM `/ats/prod/*` (ap-southeast-2) → `.env` (mode 600, written atomically, values
      single-quoted so Compose takes `$` literally; refuses a value with a quote or line break, and an empty
      result), then appends `/opt/ats/image.env`. `/opt/ats/fetch-env.sh` is a symlink to it.
- [x] `deploy.sh <sha>`: runs from a temp copy (a checkout can rewrite it), `flock` so deploys never overlap,
      records the live image, commit and `.env` as the rollback target, checks out the commit, writes `image.env`
      (`ECR_IMAGE=ghcr.io/adarsha789/ats-hire`, `IMAGE_TAG=<sha>`), renders `.env`, pulls `web` and `worker`,
      `up -d --wait` (5 minutes) with the awslogs override, and checks that `/healthz` reports the sha. On failure
      it rolls back and exits 1. Keeps 3 app images (never the live one or the rollback target). Tested locally
      with a stub `docker`: first deploy from `ats-hire:manual`, a repeat, a failure with rollback (including back
      to a pre-Phase-5 commit without the override file) and image pruning.
- [x] `deploy-watch.sh` with `ats-deploy-watch.service`/`.timer` (every 2 minutes, as `ubuntu`, journal): reads
      `:prod` anonymously from GHCR (index → linux/amd64 → `org.opencontainers.image.revision`), deploys when the
      digest differs from `/opt/ats/deployed-digest`, skips a digest whose deploy failed (`failed-digest`), does
      nothing while `/opt/ats/deploy-paused` exists, and logs one line and exits 0 while no public `:prod` exists.
      Tested against GHCR (our missing package, and a public multi-arch image).
- [x] `docker-compose.awslogs.yml`: every service logs to CloudWatch `/ats/prod` (`tag {{.Name}}`, non-blocking).
      A changed driver drops the base file's json-file options (checked with `docker compose config`).
- [x] `backup.sh` (`pg_dump | gzip` → `s3://$AWS_STORAGE_BUCKET_NAME/backups/db/`, bucket read from `.env`,
      partial upload removed on failure, size check) and `restore.sh` (scratch database, `jobs` row count against
      the live one, always dropped).
- [x] `install.sh` (sudo, idempotent): checks prerequisites (Docker with compose and buildx, the AWS CLI snap, jq,
      `ubuntu` in the docker group, the clone), installs and enables the timer, makes the symlink (keeps an old
      file as `.bak-<time>`), puts exactly one backup line in ubuntu's crontab, prints what changed; never touches
      the containers.
- [x] `/healthz` reports `version` (the git sha, from `IMAGE_TAG`); tests in `hardening.test.ts` and e2e.
- [x] CLAUDE.md: migrations stay backward compatible (add first, remove in a later release) so a rollback works.
- [x] Docs: `RUNBOOK.md`, `SECRETS.md`, `SECURITY.md`; `.env.example` and the S3 region default now ap-southeast-2.
- [x] CI: `shellcheck deploy/server/*.sh`, as a step in the `test` job (job names unchanged).

### Manual steps (Phase 5)

On the server, as `ubuntu` unless marked:

1. Bring the repo up to date (only files change; the running containers are untouched):
   `git -C /opt/ats/app fetch && git -C /opt/ats/app checkout --detach origin/main`.
2. `sudo /opt/ats/app/deploy/server/install.sh` and read its summary. It enables the timer: until Phase 6 publishes
   `:prod`, the journal shows one "no public image" line every 2 minutes.
3. Replace the `dc` alias in `~/.bashrc` with the one in [RUNBOOK.md](RUNBOOK.md) (adds the awslogs override).
4. `/opt/ats/fetch-env.sh` should print `wrote 16 settings`. The values in `.env` are now single-quoted.
5. Instance role, in IAM: S3 `GetObject`/`PutObject`/`DeleteObject` on `backups/db/*` as well as `media/*`, and
   `ListBucket` for both prefixes; CloudWatch Logs `CreateLogStream` and `PutLogEvents` on `/ats/prod` (already
   there). The ECR permissions can go. Details: [SECURITY.md](SECURITY.md).
6. `/opt/ats/app/deploy/server/backup.sh`, then `/opt/ats/app/deploy/server/restore.sh`: both end with `OK`.
7. S3 → the bucket → Management → Lifecycle rule for the prefix `backups/db/`: expire current versions after 30 days
   (or what you choose).
8. After the next nightly run (`tail /opt/ats/backup.log`), delete the old `/opt/ats/backup.sh` and the
   `/opt/ats/fetch-env.sh.bak-*` copy.
9. The first deploy (Phase 6) switches logging to CloudWatch and recreates every container, including Postgres and
   Caddy: about a minute of downtime.

## Phase 6: CD without AWS credentials

GitHub publishes, the server pulls. `.github/workflows/deploy.yml`:

- [x] Triggered by `workflow_run` when CI completes successfully on a push to `main` (only this repo's, not pull
      requests), and deploys exactly that run's head sha. `workflow_dispatch` with an optional `sha` makes an
      existing build prod again (rollback, no rebuild); with no sha it takes the newest commit on `main` that passed
      CI. A sha must be 40 hex characters and on `main`.
- [x] `environment: production` (required reviewer, `main` only): every run waits for approval. Permissions
      `contents: read`, `packages: write`, `actions: read` (to find the newest successful CI run). Concurrency group
      `deploy-production`, never cancelling a running deploy.
- [x] Logs in to ghcr.io with `GITHUB_TOKEN`; skips the build if `:<sha>` exists, else builds linux/amd64 with buildx
      from CI's gha cache and pushes it with `org.opencontainers.image.revision=<sha>`,
      `org.opencontainers.image.source` and `title`. Checks the revision label, then points `:prod` at the same
      digest with `imagetools create` (no rebuild) and checks it.
- [x] Verify: polls `${{ vars.SITE_URL }}/healthz` every 15 s for up to 10 minutes until `version` is the sha; on
      timeout the error names the likely causes (package still private, `journalctl -u ats-deploy-watch`, a paused or
      failed deploy, Cloudflare challenging the runners).
- [x] Job summary: commit, image and whether it was built, digest, approval → `:prod` and approval → live.
- [x] No AWS keys, no OIDC, no SSH. actionlint is clean; the summary and verify scripts and the `imagetools` formats
      were tried locally against real GHCR images. The first real run is the merge of this phase.
- [x] RUNBOOK: approving a deploy, rolling back from the Actions tab, making the package public, pausing.

### Manual steps (Phase 6)

1. Merge, wait for CI on `main`, then approve the Deploy run (Actions → Deploy → Review deployments → production →
   Approve and deploy). The first push creates the package as **private**.
2. As soon as the run's log shows `:prod -> sha256:...` (the verify step then waits up to 10 minutes), make the
   package public: `https://github.com/users/Adarsha789/packages/container/ats-hire/settings` → Change visibility →
   Public; check that Manage Actions access lists the repo with Write. Within 2 minutes the server deploys it
   (`journalctl -u ats-deploy-watch -f`); this first deploy recreates every container, about a minute of downtime.
   If the verify step timed out first, re-run the run (it skips the build).
3. `SITE_URL` (repository variable) is `http://13.238.232.120` today. When the domain and Cloudflare are in place,
   change it to `https://<domain>`; if the security group then only admits Cloudflare, GitHub's runners reach the
   site through Cloudflare, so make sure Cloudflare does not challenge them (or the verify step fails although the
   deploy worked).
4. Optional: in the `production` environment turn off "Allow administrators to bypass configured protection rules"
   so even you cannot skip the approval.

