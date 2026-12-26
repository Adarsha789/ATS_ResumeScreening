# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

IQ Hire by Unreal IQ Solutions (product and company names come from `BRAND_NAME` / `COMPANY_NAME` / `BRAND_MARK` env vars; never hard-code them): a Next.js 16 two-sided ATS (recruiters rank and manage applicants, job seekers check resumes and apply), aimed at South Asia. Scoring is done by a local, explainable matching engine with no paid AI API.

## Commands

Node 22 is required. Local dev needs no services: without `DATABASE_URL` the app uses PGlite (embedded Postgres) in `.data/pglite` and migrates it on start; without `REDIS_URL` scoring runs inline instead of through the BullMQ worker.

```bash
npm ci
npm run dev                 # http://localhost:3000
npm test                    # Vitest: engine + server tests on in-memory PGlite
npm run test:coverage       # the same with v8 coverage into coverage/ (what CI runs)
npm run typecheck           # next typegen && tsc --noEmit
npm run lint                # ESLint, zero warnings allowed
npx vitest run tests/server/flows.test.ts -t "blind screening"   # one file / one test
TEST_SEMANTIC=1 npm test    # also the embedding-model parity test (downloads the model into MODEL_CACHE_DIR, default .models/)
DATABASE_URL=postgres://... npm run test:e2e   # next build, migrate, start, then drive it over HTTP (tests/e2e)
npm run db:generate         # after editing src/db/schema.ts: writes a migration into drizzle/
npm run admin:create -- <email>   # staff user; then npm run totp:enroll -- <email> (admin needs a TOTP code)
```

Tests: `vitest.config.ts` forces `ENABLE_SEMANTIC=0`, so unit tests use the token-overlap fallback unless `TEST_SEMANTIC=1`. Server tests call `useTestDb()` from `tests/server/helpers.ts` (a migrated in-memory PGlite per file, emptied before each test, temp `MEDIA_ROOT`); resume fixtures are in `tests/fixtures/`. `scripts/e2e.sh` needs a disposable Postgres: it runs the standalone server on port 3100 without Redis, logs to `/tmp/iqhire-e2e.log` (`E2E_LOG`), and `E2E_SKIP_BUILD=1` reuses an existing `.next/standalone`. `make lint` runs typecheck and lint together. Gitleaks also runs as a pre-commit hook (`.pre-commit-config.yaml`); allow-list known test secrets in `.gitleaksignore`.

`npm run build` runs `next build` (standalone output) and `scripts/bundle.mjs`, which bundles the worker and CLI scripts into `dist/*.mjs` for the image. The Dockerfile bakes the embedding model in with `dist/fetch-model.mjs`, so production never downloads it at runtime (CI checks this with the network off).

Docker (web, worker, Postgres, Redis, Caddy). `docker/entrypoint.sh` dispatches on `web` (runs migrations, then the Next.js server) / `worker` / `migrate` / `create-admin` / `totp-enroll`. `docker-compose.yml` is the local stack (builds the image, Caddy on :8080); `docker-compose.prod.yml` is production on a 2 GB EC2 host (pulls `${ECR_IMAGE}:${IMAGE_TAG}`, never builds, memory limits, only Caddy publishes ports, `docker/Caddyfile.prod` behind Cloudflare). Compose builds `DATABASE_URL` from `POSTGRES_*`, so the password must be URL-safe.

```bash
make up | down | logs          # local; add PROD=1 for docker-compose.prod.yml
docker compose run --rm web create-admin <email>
docker compose run --rm web totp-enroll <email>
```

CI (`.github/workflows/ci.yml`) runs the jobs `test`, `e2e`, `docker` (build, offline model check, Trivy), `audit`, `gitleaks` and `codeql`. They are required checks on `main` by name, so don't rename them; actions are pinned to commit SHAs. `.npmrc` skips onnxruntime-node's GPU download.

Deploys are pull-based (`deploy/server/`, see `docs/RUNBOOK.md`): after CI passes on `main`, `.github/workflows/deploy.yml` (a separate workflow, triggered by `workflow_run`, so it is not a required check) waits for approval in the `production` environment, publishes `ghcr.io/adarsha789/ats-hire:<sha>` and moves `:prod`; on the server a systemd timer runs `deploy-watch.sh`, which calls `deploy.sh <sha>` (health wait, automatic rollback to the previous image). GitHub holds no AWS credentials. Check those scripts with `shellcheck deploy/server/*.sh` (CI does, in the `test` job).

**Migrations must stay backward compatible with the previous release**, because a rollback runs the previous image against the already-migrated database: add first (new nullable or defaulted columns, new tables), and remove or rename only in a later release once no running code uses the old shape.

Production work is phased; progress, SSM settings and the manual AWS steps live in `docs/ROADMAP.md`. AWS resources are created by hand: change only repo code and config.

## Next.js 16 notes

This is not the Next.js in most training data; read `node_modules/next/dist/docs/` before using an API you are unsure of (`next dev` writes the same reminder into `AGENTS.md` and puts it back if it is deleted). In particular: middleware is `src/proxy.ts` (`export function proxy`, always Node); `params`, `searchParams`, `cookies()` and `headers()` are async; `forbidden()` needs `experimental.authInterrupts`. A server action that is bound to an argument (`.bind`) and used with `useActionState` hangs when the form is submitted without JavaScript, so pass ids in hidden inputs instead (the e2e tests submit forms without JavaScript and catch this).

## Architecture

**`src/engine/` is a standalone package with no framework, database or app imports** (ESLint enforces it). It is a faithful port of the former Python engine: `tests/parity/golden.json` holds the Python outputs and `tests/engine/parity.test.ts` checks every step against them; `py.ts` reproduces Python's string and regex semantics, so use it rather than JS built-ins when porting logic. Public API is `src/engine/index.ts`. Pipeline:

- `text.ts` / `extract.ts`: PDF (unpdf), DOCX (mammoth) and TXT extraction (`ExtractionError`), normalisation, `fold`, tokenisation with light stemming.
- `sections.ts`: splits a resume or JD into sections by heading aliases and classifies JD lines (must / nice / responsibility).
- `documents.ts`: `parseResume` → `ResumeDoc`, `analyzeJob` → `JobDoc`, contact extraction, `redact` (for blind screening).
- `skills.ts` + `skillsData.ts`: skills taxonomy in a line format (`Canonical | category | aliases | implies`). Implied skills get partial credit, and evidence strength depends on the section the skill was found in.
- `experience.ts`: date-range timeline with overlap merging, Bikram Sambat → AD conversion, required-years and education-level parsing (includes South Asian degrees).
- `lexical.ts`: BM25 over `CorpusStats`, platform-wide document frequencies so scores don't drift between batches.
- `semantic.ts`: `bge-small-en-v1.5` ONNX embeddings via transformers.js (CLS pooling) that match each JD requirement line to a resume chunk. Loaded lazily once per process. If `ENABLE_SEMANTIC=0` or the model is unavailable, it falls back to token overlap, and the result's `requirements_method` records which path ran.
- `quality.ts`: `resumeChecks` gives a 0–100 ATS-readability score. Only the public resume checker uses it; it plays no part in job-match scoring.
- `scorer.ts`: `scoreResume` (async) combines components with `DEFAULT_WEIGHTS`. A component the job doesn't use is dropped and the remaining weights are renormalised; per-job weights override the defaults. Years in roles that use the job's skills count in full and other years at 25% (that rule is here, not in `experience.ts`). Bump `ENGINE_VERSION` when scoring semantics change. Protected attributes (name, gender, age, religion, caste, marital status, photo, institution) must never feed into the score.

**`src/server/` holds the business logic, free of Next.js APIs so it can be tested directly** (only `request.ts` uses `next/headers`). `services.ts` is the only glue between the DB and the engine: upload validation, resume storage and extraction, the `corpus_state` row (updated under `select ... for update`), an LRU cache of job analysis and requirement vectors keyed on `(job.id, job.updatedAt)`, and `scoreApplication`. `queue.ts` sends scoring to BullMQ (`src/worker.ts` consumes it) or runs it inline without Redis; editing a job's requirements or weights triggers a rescore. `ats.ts` is the recruiter and candidate logic, `web.ts` the public site, `accounts.ts` users and sessions, `admin.ts` the staff admin.

**Data** (`src/db/schema.ts`, Drizzle, migrations in `drizzle/`): `organizations` (the tenant, with `blind_screening`), `users` (email login, `account_type` candidate|recruiter, recruiters belong to one org with `org_role` owner|member), `sessions` (sha256 of the `sid` cookie; `otp_verified` for the admin), `jobs` (per-job `weights`), `resumes` (owned by a candidate or by an org for bulk uploads), `applications` (status, score, JSON `result`, stage; one per resume hash per job), `notes`, `stage_events` (audit trail), `corpus_state`. `src/db/index.ts` picks node-postgres or PGlite from `DATABASE_URL`.

**App** (`src/app/`): pages are server components; forms post to server actions (`actions.ts` next to the pages) that call `src/server`. Route handlers cover bulk upload, CSV export, stage changes, downloads, JSON helpers, `/healthz`, robots and sitemaps. `src/proxy.ts` adds trailing slashes, the CSP nonce, flash messages (a short-lived `flash` cookie handed over in the `x-flash` header) and serves the admin: `/${ADMIN_URL}/` is rewritten to the internal `src/app/x-admin/`, which 404s when requested directly. Styles are one stylesheet, `src/app/globals.css`.

**Production behaviour (tests in `tests/server/hardening.test.ts`):**
- Client IP for rate limiting comes only from proxy-set headers (`TRUST_CLOUDFLARE`, `TRUSTED_PROXY_COUNT`); Caddy overwrites `CF-Connecting-IP` and `X-Forwarded-For` with the verified IP.
- Media goes to private S3 when `AWS_STORAGE_BUCKET_NAME` is set (instance role, no ACLs); downloads redirect to a short-lived signed URL after the permission checks, or stream from disk.
- `/healthz` checks DB and Redis and reports the running git sha as `version` (from `IMAGE_TAG`).
- Admin sign-in needs a staff account, password and a TOTP code (no reuse). Sentry is optional (`SENTRY_DSN`) and must not collect personal data (`src/server/sentry.ts`).
- Security headers and CSP come from `next.config.ts` and `src/proxy.ts`; secure cookies and HSTS follow from an https `SITE_URL`.

**Multi-tenancy and privacy rules (tests check these):** recruiter logic gets objects through `orgJob` / `orgApplication`, which filter by the user's organization and throw `NotFound`; pages call `requireRecruiter()` / `requireCandidate()`. Uploaded resumes are only served through the permission-checked `/files/resume/<id>/` route. With blind screening on, identity is hidden (including the engine's extracted profile) unless `?reveal=1` is passed.

All deploy-specific config comes from env vars read in `src/lib/config.ts` (see `.env.example`).
