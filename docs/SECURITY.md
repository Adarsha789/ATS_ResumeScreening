# Security setup

What protects the code, the release path and the server, and which parts are set by hand.

## GitHub

- **2FA on the account** (a passkey or an authenticator app; not SMS). Keep the recovery codes offline. Anyone who
  can push `:prod` controls the server, so this account is the most important key.
- **Branch ruleset on `main`** (Settings → Rules → Rulesets; details in [ROADMAP.md](ROADMAP.md), Phase 4): no
  deletion or force push, changes only through pull requests with conversations resolved, and the checks `test`,
  `e2e`, `docker`, `audit`, `gitleaks` and `codeql` must pass on an up-to-date branch. Bypass list empty.
- **Dependabot:** alerts and security updates on; `.github/dependabot.yml` opens weekly updates for npm, Docker
  images, Compose files and GitHub Actions. Merge them when green.
- **Secret scanning and push protection** on. `gitleaks` scans the whole history in CI and as a pre-commit hook.
- **CI:** read-only `GITHUB_TOKEN` by default, every action pinned to a commit SHA, CodeQL and Trivy results in the
  Security tab, `npm audit` for production dependencies.
- **Release path:** only `.github/workflows/deploy.yml` pushes images, with the built-in `GITHUB_TOKEN`
  (`contents: read`, `packages: write`, `actions: read`; CI itself stays read-only). Every run waits for the
  **production** environment, whose required reviewer is you and which only `main` may deploy to; it builds only
  commits that passed CI on `main` and refuses a commit that is not on `main`. The package is public so the server
  can pull it anonymously: the image holds no settings or secrets (they are read from SSM at runtime) and the source
  is public anyway. The environment's "Allow administrators to bypass" setting lets you skip your own approval;
  turn it off for a strict gate.

## AWS

- **Root user:** MFA on, no access keys, used only for account and billing tasks.
- **Daily work:** an IAM user (or IAM Identity Center user) with admin rights and MFA, console only.
- **Instance role** (the only AWS identity the server has; nothing on the server holds AWS keys):
  - SSM: `ssm:GetParametersByPath` on `arn:aws:ssm:ap-southeast-2:<account>:parameter/ats/prod` (and `/ats/prod/*`).
  - S3: `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on the bucket's `media/*` and `backups/db/*`, and
    `s3:ListBucket` on the bucket (limited to the prefixes `media/` and `backups/db/`).
  - CloudWatch Logs: `logs:CreateLogStream` and `logs:PutLogEvents` on the log group `/ats/prod`.
  - No ECR permissions are needed any more (images come from GHCR).
- **Instance metadata:** IMDSv2 required. Keep the hop limit at 2: the app containers use the role for S3.
- **Network:** the security group allows 80/443 (ideally only from Cloudflare's ranges) and SSH only from your IP;
  Caddy is the only container that publishes ports; Cloudflare SSL mode "Full (strict)".
- **Server:** SSH keys only, unattended security upgrades on, `.env` mode 600.

### Why GitHub has no AWS access (no OIDC)

The usual way to let GitHub Actions deploy to AWS is an IAM OIDC identity provider plus a role that workflows assume
with short-lived tokens. The AWS Free plan this account is on blocks creating IAM OIDC identity providers, and the
alternative, long-lived access keys stored as GitHub secrets, would let anyone who gets those keys into the AWS
account. So the direction is reversed: GitHub only publishes a public image, and the server pulls it.

- GitHub holds no AWS credentials, and the server holds no GitHub credentials (public repo, public package).
- The server deploys only what `:prod` points at, and only a commit that exists on `origin` (`deploy.sh` checks).
  Moving `:prod` needs the environment approval.
- Trade-offs: a deploy starts up to 2 minutes after approval, and a hijacked GitHub account could still publish a
  bad `:prod`. 2FA, the ruleset and the approval step are what guard that. `touch /opt/ats/deploy-paused` on the
  server stops all deploys at once.

If the account moves to the Paid plan, OIDC becomes possible; the pull model can stay regardless.

## The app

- **Admin:** at the unguessable `ADMIN_URL`; staff accounts only, password plus a TOTP code, and a code cannot be
  used twice. Create staff with `create-admin`, enroll with `totp-enroll` ([RUNBOOK.md](RUNBOOK.md)).
- Rate limits use the client IP from Cloudflare as verified by Caddy; security headers and a nonce-based CSP on every
  page; secure cookies and HSTS with an https `SITE_URL`.
- Resumes are private: served only through permission-checked routes, from a private S3 bucket via short-lived
  signed URLs. Blind screening hides identity from recruiters.
- Sentry, if turned on, collects no personal data.
