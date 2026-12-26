# IQ Hire

**Explainable AI applicant tracking system for South Asia, developed by Unreal IQ Solutions.** The product and
company names come from `BRAND_NAME` and `COMPANY_NAME`.

Two-sided hiring platform:

- **Employers / recruiters**: post jobs, bulk-upload resumes, get a ranked shortlist with the evidence behind every score, run a hiring pipeline with notes and an audit trail, use blind screening, and export to CSV. Each job gets a careers page indexed by Google for Jobs.
- **Job seekers**: free ATS resume checker (no sign-up, nothing stored), match score before applying, one-click apply and application tracking.

## Matching engine (`src/engine/`)

Hybrid, explainable, CPU-only. **No paid AI API.**

| Signal | How |
|---|---|
| Must-have / nice-to-have skills | ~300-skill taxonomy with aliases (k8s → Kubernetes) and implication links (PostgreSQL → SQL, partial credit). Evidence strength depends on section: used in experience > only listed. |
| Job requirements | Each JD requirement line is matched to the closest resume chunk with local embeddings (`bge-small-en-v1.5`, ONNX through transformers.js). Falls back to token overlap if the model is unavailable. |
| Experience | Date-range timeline with overlap merging; Bikram Sambat years converted; **relevant** years (roles using the job's skills) count fully, other years count at 25%. |
| Keywords | BM25 with platform-wide document frequencies, so scores are stable across batches. |
| Education | Level detection incl. South Asian degrees (BBS, BIM, CSIT, +2/NEB, SEE/SLC…). |

Each part's weight is adjustable per job. Name, gender, age, religion, caste, marital status, photo and institution are never scored. The engine imports no framework code and is tested on its own.

## Stack

Next.js 16 (App Router, server actions) · TypeScript · PostgreSQL 16 (Drizzle ORM) · Redis + BullMQ · Caddy (automatic HTTPS) · Docker Compose.

## Develop

Needs Node 22. No database or Redis needed: without `DATABASE_URL` the app uses an embedded Postgres (PGlite) in
`.data/`, and without `REDIS_URL` scoring runs inline.

```bash
npm ci
npm run dev                  # http://localhost:3000
npm test                     # engine + server tests (in-memory Postgres)
npm run typecheck && npm run lint
DATABASE_URL=postgres://user:pass@localhost:5432/scratch npm run test:e2e   # builds and drives the real server
TEST_SEMANTIC=1 npm test     # also the embedding-model parity test (downloads ~130 MB into .models/)
```

Staff accounts for the admin (`/ADMIN_URL/`, default `/admin/`): `npm run admin:create -- you@example.com`, then
`npm run totp:enroll -- you@example.com` and scan the QR code. Change the schema in `src/db/schema.ts`, then
`npm run db:generate` to write a migration into `drizzle/`.

## Run with Docker

```bash
cp .env.example .env          # set POSTGRES_PASSWORD (letters and digits)
docker compose up -d --build  # http://localhost:8080
docker compose run --rm web create-admin you@example.com
docker compose run --rm web totp-enroll you@example.com
```

One image serves both roles: `web` runs the migrations and the Next.js server; `worker` scores applications from the
queue. The embedding model is baked into the image.

## Production on AWS (2 GB server)

One EC2 t3.small in ap-southeast-2 behind Cloudflare. `docker-compose.prod.yml` runs a prebuilt image from GHCR
(`ghcr.io/adarsha789/ats-hire`) with memory limits; nothing is built on the server. Releases are pulled: a systemd
timer on the server deploys the image tagged `:prod` with `deploy/server/deploy.sh` (health wait, automatic rollback),
so GitHub holds no AWS credentials. Settings come from SSM Parameter Store, logs go to CloudWatch, and the database is
backed up nightly to S3.

- [docs/RUNBOOK.md](docs/RUNBOOK.md): deploy, pause, rollback, backups and restore, incidents
- [docs/SECRETS.md](docs/SECRETS.md): every setting and how to rotate it
- [docs/SECURITY.md](docs/SECURITY.md): accounts, the release path, why there is no OIDC
- [docs/ROADMAP.md](docs/ROADMAP.md): progress and the manual AWS steps

## SEO built in

Server-rendered pages, canonical URLs, Open Graph/Twitter cards, `robots.txt`, sitemap index (static pages, jobs, companies, city pages), JSON-LD for `JobPosting` (Google for Jobs), `Organization`, `WebSite` search box, `SoftwareApplication`, `FAQPage` and `BreadcrumbList`. No render-blocking web fonts. Private areas are disallowed in robots, and filtered/empty listings are `noindex`.

## Before launch: checklist

- [ ] Legal review of the privacy and terms pages (`src/app/privacy/`, `src/app/terms/`; drafts)
- [ ] Real `SUPPORT_EMAIL` and SMTP credentials
- [ ] Google Search Console + sitemap submission
- [ ] Daily backups scheduled (`deploy/server/install.sh` sets up the cron job; test with `restore.sh`)
