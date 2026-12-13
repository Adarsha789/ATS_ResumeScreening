# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

IQ Hire by Unreal IQ Solutions (product and company names come from `BRAND_NAME` / `COMPANY_NAME` / `BRAND_MARK` env vars; never hard-code them): a Django 6 two-sided ATS (recruiters rank and manage applicants, job seekers check resumes and apply), aimed at South Asia. Scoring is done by a local, explainable matching engine with no paid AI API.

## Commands

Local dev (no Docker). Without `POSTGRES_HOST` it uses SQLite. Without `REDIS_URL`, Celery runs tasks inline (`CELERY_TASK_ALWAYS_EAGER`) and the cache is locmem:

```bash
source .venv/bin/activate
pip install -r requirements-dev.txt && pre-commit install
make dev        # migrate + runserver with DJANGO_DEBUG=1
```

Dependencies are pinned with pip-tools: edit `requirements.in` / `requirements-dev.in`, then `pip-compile --strip-extras --no-emit-index-url <file>.in`. Never edit the `.txt` files by hand.

Leaving `DJANGO_SECRET_KEY` unset only works when `DJANGO_DEBUG=1` or `DJANGO_TESTING=1`; otherwise settings raise on import.

Tests and lint (`make test` and `make lint` run what CI runs; CI also fails on missing migrations and ruff errors):

```bash
make test
make lint       # ruff (correctness rules only, ruff.toml) + check --deploy --fail-level WARNING with prod-like env
DJANGO_TESTING=1 ENABLE_SEMANTIC=0 python manage.py makemigrations --check --dry-run
DJANGO_TESTING=1 ENABLE_SEMANTIC=0 python manage.py test tests
# single class / test
DJANGO_TESTING=1 ENABLE_SEMANTIC=0 python manage.py test tests.test_web.FlowTests.test_bulk_upload_scores_and_ranks
DJANGO_TESTING=1 ENABLE_SEMANTIC=0 python -m unittest tests.test_engine.ScoringTests   # engine tests need no Django
# S3 tests use moto (dev-only) and skip inside the production image
# embedding-model test (downloads ~130 MB model into MODEL_CACHE_DIR, default .models/)
TEST_SEMANTIC=1 python -m unittest tests.test_engine.SemanticTests
```

Docker (web, worker, Postgres, Redis, Caddy). `docker/entrypoint.sh` dispatches on `web` / `worker` / `manage <args>`, and `web` runs migrations on start. `docker-compose.yml` is the local stack (builds the image, Caddy on :8080); `docker-compose.prod.yml` is production on a 2 GB EC2 host (pulls `${ECR_IMAGE}:${IMAGE_TAG}`, never builds, memory limits, only Caddy publishes ports, `docker/Caddyfile.prod` behind Cloudflare):

```bash
make up | down | logs          # local; add PROD=1 for docker-compose.prod.yml
docker compose run --rm web manage createsuperuser
docker compose run --rm web manage totp_enroll <email>   # admin requires a TOTP code
```

Production work is phased; progress, SSM settings and the manual AWS steps live in `docs/ROADMAP.md`. AWS resources are created by hand: change only repo code and config.

## Architecture

**`engine/` is a standalone package with no Django imports.** Keep it that way: it is unit-tested on its own (`tests/test_engine.py` uses plain `unittest`). Its public API is `engine/__init__.py`. Pipeline:

- `text.py`: PDF/DOCX/TXT extraction (`ExtractionError`), normalisation, `fold`, tokenisation with light stemming.
- `sections.py`: splits a resume or JD into sections by heading aliases and classifies JD lines (must / nice / responsibility).
- `documents.py`: `parse_resume` → `ResumeDoc`, `analyze_job` → `JobDoc`, contact extraction, `redact` (for blind screening).
- `skills.py` + `skills_data.py`: skills taxonomy in a line format (`Canonical | category | aliases | implies`). Implied skills get partial credit (`IMPLIED_CREDIT`), and evidence strength depends on the section the skill was found in.
- `experience.py`: date-range timeline with overlap merging, Bikram Sambat → AD conversion, required-years and education-level parsing (includes South Asian degrees).
- `lexical.py`: BM25 over `CorpusStats`, which are platform-wide document frequencies so scores don't drift between batches.
- `semantic.py`: fastembed `bge-small-en-v1.5` embeddings that match each JD requirement line to a resume chunk. Loaded lazily once per process. If `ENABLE_SEMANTIC=0` or the model is unavailable, it falls back to token overlap, and the result's `requirements_method` records which path ran.
- `quality.py`: `resume_checks` gives a 0–100 ATS-readability score with pass/warn/fail checks. Only the public resume checker (`apps/web/views.py`) uses it; it plays no part in job-match scoring.
- `scorer.py`: `score_resume` returns a dict combining components with `DEFAULT_WEIGHTS`. A component the job doesn't use is dropped and the remaining weights are renormalised. Per-job weights override the defaults. For experience, years in roles that use the job's skills count in full and other years count at 25%; that rule is in `scorer.py`, not `experience.py`. Bump `ENGINE_VERSION` when scoring semantics change. Protected attributes (name, gender, age, religion, caste, marital status, photo, institution) must never feed into the score.

**`apps/ats/services.py` is the only glue between the DB and the engine:** upload validation, resume storage and extraction, the `CorpusState` singleton row (updated under `select_for_update`), an in-process LRU cache of job analysis and requirement vectors keyed on `(job.pk, job.updated_at)`, and `score_application`. `apps/ats/tasks.py` wraps scoring in Celery tasks (`process_application`, `rescore_job`; editing a job's requirements triggers a rescore).

**Django apps:**
- `apps/accounts`: custom email-login `User` (`AUTH_USER_MODEL = accounts.User`, no username) with `account_type` candidate|recruiter, plus `Organization` (the tenant, with a `blind_screening` flag). Recruiters belong to one org with `org_role` owner|member.
- `apps/ats`: `Job` (belongs to an org, has per-job `weights`), `Resume` (owned by a candidate or by an org for bulk uploads), `Application` (status, score, JSON `result`, pipeline stage), `Note`, `StageEvent` (audit trail), `CorpusState`. Covers recruiter views (dashboard, pipeline, bulk upload, weights, CSV export) and candidate views.
- `apps/web`: public marketing, SEO and careers pages, the resume checker, the apply flow, sitemaps, JSON-LD (`seo.py`), and a cache-based fixed-window rate limiter (`ratelimit.py`).

**Production behaviour (tests in `tests/test_hardening.py`):**
- Client IP for rate limiting comes only from proxy-set headers (`TRUST_CLOUDFLARE`, `TRUSTED_PROXY_COUNT`); Caddy overwrites `CF-Connecting-IP` and `X-Forwarded-For` with the verified IP.
- Media goes to private S3 when `AWS_STORAGE_BUCKET_NAME` is set (instance role, no ACLs); `services.download_response` redirects to a short-lived signed URL after the view's permission checks, or streams from disk.
- `/healthz` checks DB and Redis. `HealthCheckMiddleware` answers it first so container checks on `127.0.0.1` pass host validation.
- Admin lives at `ADMIN_URL` behind django-otp (`OTPAdminSite`). Sentry is optional (`SENTRY_DSN`) and must not collect personal data (`config/sentry.py`).
- `check --deploy` must stay clean with production settings.

**Multi-tenancy and privacy rules (tests check these):** recruiter views get objects through `_org_job` / `_org_application`, which filter by `request.user.organization`, and access is gated by `recruiter_required` / `candidate_required`. Uploaded resumes are never served from `MEDIA_ROOT` directly, only through the permission-checked `resume_download` view. With blind screening on, identity is hidden unless `?reveal=1` is passed.

Server-rendered Django templates live in `templates/`, with a single `static/css/app.css` and `static/js/app.js`. All deploy-specific config comes from env vars in `config/settings.py` (see `.env.example`).
