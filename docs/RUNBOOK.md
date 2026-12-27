# Runbook (production server)

One EC2 t3.small in ap-southeast-2 (Sydney) running Docker Compose behind Cloudflare. Releases are pulled: after you
approve a run of the Deploy workflow, GitHub publishes `ghcr.io/adarsha789/ats-hire:<git sha>` and moves the `:prod`
tag; the server notices within 2 minutes and deploys it. GitHub holds no AWS credentials (see [SECURITY.md](SECURITY.md)).

Run everything as `ubuntu` unless it says `sudo`. Scripts are in `/opt/ats/app/deploy/server/`.

| Path | What |
|---|---|
| `/opt/ats/app` | the repo, checked out (detached) at the live commit |
| `/opt/ats/app/.env` | settings rendered from SSM, plus `image.env` (mode 600; holds secrets, never copy it off the server) |
| `/opt/ats/image.env` | `ECR_IMAGE` (the GHCR image; the name is kept from the ECR plan) and `IMAGE_TAG` (git sha) |
| `/opt/ats/previous-image.env`, `previous-tag`, `previous-sha`, `previous.env` | the release before the live one (rollback target) |
| `/opt/ats/deployed-digest` | digest of the `:prod` image the watcher last deployed |
| `/opt/ats/failed-digest` | a `:prod` digest whose deploy failed; the watcher skips it |
| `/opt/ats/deploy-paused` | if this file exists, the watcher does nothing |
| `/opt/ats/backup.log` | output of the nightly backup |
| `/opt/ats/fetch-env.sh` | symlink to `deploy/server/fetch-env.sh` |

The compose command needs both files. Put this in `~/.bashrc` instead of the old alias (a plain
`docker compose -f docker-compose.prod.yml up -d` would switch the logs back from CloudWatch to local files):

```bash
alias dc='docker compose -f /opt/ats/app/docker-compose.prod.yml -f /opt/ats/app/deploy/server/docker-compose.awslogs.yml'
```

## Check what is running

```bash
curl -s https://$DOMAIN/healthz          # {"ok":true,"version":"<git sha>","db":"ok","redis":"ok"}
cat /opt/ats/image.env
dc ps                                     # every service "healthy"
journalctl -u ats-deploy-watch -n 50      # deploy watcher (and deploy.sh output when it ran)
systemctl list-timers ats-deploy-watch.timer
```

Container logs are in CloudWatch Logs, group `/ats/prod` (7 days), one stream per container (`ats-web-1`, ...).
`dc logs -f web` still works on the server.

## Deploy

### Approve a deploy

Normal path: merge to `main`. When CI passes on `main`, the **Deploy** workflow (`.github/workflows/deploy.yml`)
starts for exactly that commit and waits for you:

1. GitHub → **Actions** → **Deploy** → the waiting run (or the email/notification "Review pending deployments").
2. **Review deployments** → tick **production** → **Approve and deploy**. (Reject, or just leave it: it expires after
   30 days.)
3. The job pushes `ghcr.io/adarsha789/ats-hire:<sha>` (built from CI's layer cache; skipped if that tag exists),
   points `:prod` at the same digest, then polls `SITE_URL/healthz` every 15 seconds until it reports the new sha.
   It fails after 10 minutes if it never does, and says what to check.
4. The run's summary shows the commit, the image digest and the time from approval to live.

Deploys never overlap and a running one is never cancelled; if several merges are waiting, GitHub keeps only the
newest waiting run. No AWS keys, OIDC or SSH are involved: the repository variable `SITE_URL` (Settings → Secrets
and variables → Actions → Variables) is all the workflow knows about the server.

### What the server does

Within 2 minutes of `:prod` moving, the watcher runs `deploy.sh <sha>`:

1. takes `/opt/ats/deploy.lock` (a second deploy waits),
2. records the live release as the rollback target,
3. checks out the commit, writes `image.env`, renders `.env` from SSM,
4. pulls `web` and `worker`, runs `up -d`, waits up to 5 minutes for every service to be healthy and checks that
   `/healthz` reports the new sha,
5. keeps the newest 3 app images (always the live one and the rollback target).

If any step fails it rolls back (step 2's release, its commit and its `.env`), exits 1, and the watcher records the
digest in `failed-digest` so it does not retry it every 2 minutes. Fix forward with a new commit, or retry the same
one with `rm /opt/ats/failed-digest`.

On the server, by hand (any commit that has an image on GHCR; the full 40-character sha). This bypasses the
approval, so prefer the Actions tab:

```bash
/opt/ats/app/deploy/server/deploy.sh <sha>
```

Deploying the sha that is already live only renders `.env` again and makes sure everything runs (that is also how
to apply a changed setting, below).

The first deploy after the switch to CloudWatch logging recreates every container, including Postgres and Caddy:
expect about a minute of 502s.

### Make the GHCR package public (once, after the first push)

GHCR creates the package as **private** on the first push, and the server reads it anonymously, so until it is
public the watcher logs `no public image ghcr.io/adarsha789/ats-hire yet ...` every 2 minutes and the Deploy run's
verify step times out.

1. github.com → your profile → **Packages** → **ats-hire** (or
   `https://github.com/users/Adarsha789/packages/container/ats-hire/settings`).
2. **Package settings** → Danger Zone → **Change visibility** → **Public**, type the name to confirm.
3. On the same page check that **Manage Actions access** lists `ATS_ResumeScreening` with the **Write** role (the
   first push links it through the `org.opencontainers.image.source` label).

Then re-run the failed Deploy run, or wait: the watcher picks `:prod` up on its next check.

## Pause and pin

Pausing is done on the server and stops every deploy at once, whatever GitHub does. While paused, approved Deploy
runs still move `:prod` but their verify step times out.

```bash
touch /opt/ats/deploy-paused                  # watcher stops deploying (each check logs "paused")
/opt/ats/app/deploy/server/deploy.sh <sha>    # optional: pin a release by hand
rm /opt/ats/deploy-paused                     # resume
```

After a pin the watcher does not go back to `:prod` until `:prod` moves, because `deployed-digest` still names it.
To return to `:prod` straight away: `rm /opt/ats/deployed-digest`.

## Roll back

A failed deploy rolls back by itself on the server. To go back from a release that deployed fine but misbehaves:

**From the Actions tab (preferred):** Actions → **Deploy** → **Run workflow** → branch `main`, **sha** = the full
sha of the good release (from an earlier Deploy run's summary, or `cat /opt/ats/previous-tag` on the server) →
**Run workflow**, then approve it. It does not rebuild: it points `:prod` at that existing image (it refuses a sha
that was never published or is not on `main`) and waits for `/healthz` to report it. Run it with an empty sha to
deploy the newest commit on `main` that passed CI.

**On the server** (when GitHub is unavailable):

```bash
touch /opt/ats/deploy-paused                                          # or the watcher may redeploy :prod
/opt/ats/app/deploy/server/deploy.sh "$(cat /opt/ats/previous-tag)"
```

Then fix forward on `main`; once the fixed release is approved, `rm /opt/ats/deploy-paused`. (Before the first GHCR
release the rollback target is the hand-built `ats-hire:manual`; `deploy.sh` cannot deploy that by tag, only its
automatic rollback can return to it.)

Rollbacks work because migrations stay backward compatible with the previous release (add first, remove later; see
CLAUDE.md). A release that changes or drops a column the previous one uses cannot be rolled back this way: restore
the database too.

## Backups and restore

`backup.sh` runs at 02:30 server time (Asia/Kathmandu) from ubuntu's crontab: `pg_dump | gzip` to
`s3://$AWS_STORAGE_BUCKET_NAME/backups/db/ats-<UTC time>.sql.gz`. An S3 lifecycle rule on `backups/db/` deletes
old ones. Media already lives in S3 and is not dumped.

```bash
/opt/ats/app/deploy/server/backup.sh     # backup now
tail /opt/ats/backup.log                 # last nightly runs
/opt/ats/app/deploy/server/restore.sh    # test the newest backup (scratch database; live data untouched)
/opt/ats/app/deploy/server/restore.sh backups/db/ats-2026-12-24-0245Z.sql.gz   # test one backup
```

Run `restore.sh` once a month and after changing the backup setup.

**Real restore** (replaces the live database; everything after the backup is lost):

```bash
touch /opt/ats/deploy-paused
B="$(sed -n "s/^AWS_STORAGE_BUCKET_NAME=//p" /opt/ats/app/.env | tr -d "'")"
aws s3 ls "s3://$B/backups/db/" --region ap-southeast-2 | tail          # pick the key
/opt/ats/app/deploy/server/backup.sh                                     # a dump of the current state first
dc stop web worker
dc exec -T db sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "drop database \"$POSTGRES_DB\" with (force)" -c "create database \"$POSTGRES_DB\""'
aws s3 cp "s3://$B/backups/db/<key>" - --region ap-southeast-2 | gunzip \
  | dc exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null
/opt/ats/app/deploy/server/deploy.sh "$(sed -n 's/^IMAGE_TAG=//p' /opt/ats/image.env)"   # starts web and worker
rm /opt/ats/deploy-paused
```

If the backup is from an older release than the one running, deploy that older release instead (its migrations
match the data); `web` migrates forward on start.

## Change or rotate a setting

Settings live in SSM Parameter Store, `/ats/prod/NAME` in ap-southeast-2 ([SECRETS.md](SECRETS.md) lists each one and
how to rotate it). After changing one in the console, apply it:

```bash
/opt/ats/app/deploy/server/deploy.sh "$(sed -n 's/^IMAGE_TAG=//p' /opt/ats/image.env)"
```

Compose recreates only the containers whose settings changed. `POSTGRES_PASSWORD` needs a step before this one
(see SECRETS.md): Postgres reads it only when the database is first created.

## Move to a bigger instance (t3.medium)

On the AWS Free plan only free-tier-eligible instance types can be used, and t3.medium is not one; check the EC2
console's instance type list (filter "Free tier eligible") and upgrade the account to the Paid plan if needed.

1. `touch /opt/ats/deploy-paused`, then `/opt/ats/app/deploy/server/backup.sh`.
2. EC2 console: Stop the instance (not Terminate), Actions → Instance settings → Change instance type, Start.
3. Without an Elastic IP the public IP changes: update the Cloudflare DNS record (and any SSH allow-list).
4. The containers start by themselves (`restart: unless-stopped`); check `/healthz`.
5. Raise the memory limits in `docker-compose.prod.yml` in a PR (4 GB: roughly double web and worker, and set
   `WORKER_CONCURRENCY=2` in SSM), then `rm /opt/ats/deploy-paused`.

## Incident checklist

1. **Scope:** `curl -s https://$DOMAIN/healthz`, `dc ps`, Cloudflare dashboard (is it the origin or Cloudflare?).
2. **Stop changes:** `touch /opt/ats/deploy-paused`.
3. **Recent deploy?** `journalctl -u ats-deploy-watch --since -2h`; if the problem started with it, roll back (above).
4. **Logs:** CloudWatch `/ats/prod` (or `dc logs --since 30m web worker`), Sentry if `SENTRY_DSN` is set.
5. **Resources:** `free -m`, `df -h`, `docker stats --no-stream` (OOM kills show as restarts in `dc ps`).
   A full disk: `docker image prune -f`, `docker builder prune -f`, then `journalctl --vacuum-time=7d`.
6. **Dependencies:** `dc exec db pg_isready`, `dc exec redis redis-cli ping`.
7. **Restart one service:** `dc restart web` (or `worker`, `caddy`).
8. **Suspected compromise:** rotate every secret ([SECRETS.md](SECRETS.md)). Rotating them does not sign anyone
   out, so also clear the sessions (`dc exec db psql -U ats -d ats -c 'delete from sessions'`). Check CloudTrail
   for the instance role's activity, and rebuild the server from a clean AMI if in doubt.
9. **Afterwards:** `rm /opt/ats/deploy-paused` once fixed; write down what happened and what changes.
