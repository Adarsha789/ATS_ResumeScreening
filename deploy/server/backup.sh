#!/usr/bin/env bash
# Nightly database backup: pg_dump | gzip -> s3://$AWS_STORAGE_BUCKET_NAME/backups/db/ats-<UTC time>.sql.gz
# Run from ubuntu's crontab at 02:30 server time (install.sh sets it up); log in /opt/ats/backup.log.
# The bucket comes from AWS_STORAGE_BUCKET_NAME in /opt/ats/app/.env. Old backups expire by an S3 lifecycle rule.
# Media is not backed up here: with S3 media it already lives in the bucket.
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

ATS_HOME="${ATS_HOME:-/opt/ats}"
APP_DIR="${APP_DIR:-$ATS_HOME/app}"
REGION="ap-southeast-2"

log() { printf '%s backup: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }
env_get() { sed -n "s/^$1=//p" "$APP_DIR/.env" 2>/dev/null | tail -n 1 | sed "s/^'\(.*\)'\$/\1/"; }

bucket="$(env_get AWS_STORAGE_BUCKET_NAME)"
[ -n "$bucket" ] || die "AWS_STORAGE_BUCKET_NAME is not set in $APP_DIR/.env"
url="s3://$bucket/backups/db/ats-$(date -u +%F-%H%MZ).sql.gz"

log "dumping the database to $url"
# The db container knows its own user and database name.
if ! docker compose --project-directory "$APP_DIR" -f "$APP_DIR/docker-compose.prod.yml" exec -T db \
    sh -c 'exec pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' \
    | gzip | aws s3 cp - "$url" --region "$REGION" --only-show-errors; then
  aws s3 rm "$url" --region "$REGION" --only-show-errors 2>/dev/null || true
  die "backup failed; removed the partial upload"
fi

size="$(aws s3api head-object --region "$REGION" --bucket "$bucket" --key "${url#s3://"$bucket"/}" \
  --query ContentLength --output text)"
[ "${size:-0}" -gt 1024 ] || die "backup at $url is only ${size:-0} bytes"
log "OK: $url ($size bytes)"
