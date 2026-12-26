#!/usr/bin/env bash
# Test a backup:   restore.sh [s3 key, default: the newest under backups/db/]
# Restores it into a scratch database (ats_restore_<time>) in the db container, compares the row count of jobs with
# the live database, then drops the scratch database. The live database is never written. A real restore is a
# manual step in docs/RUNBOOK.md.
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

ATS_HOME="${ATS_HOME:-/opt/ats}"
APP_DIR="${APP_DIR:-$ATS_HOME/app}"
REGION="ap-southeast-2"

log() { printf '%s restore: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }
env_get() { sed -n "s/^$1=//p" "$APP_DIR/.env" 2>/dev/null | tail -n 1 | sed "s/^'\(.*\)'\$/\1/"; }

# psql in the db container as its own user: db_psql <database> [psql args...]; reads SQL from stdin.
db_psql() {
  docker compose --project-directory "$APP_DIR" -f "$APP_DIR/docker-compose.prod.yml" exec -T db \
    sh -c 'db="$1"; shift; exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$db" "$@"' sh "$@"
}

bucket="$(env_get AWS_STORAGE_BUCKET_NAME)"
[ -n "$bucket" ] || die "AWS_STORAGE_BUCKET_NAME is not set in $APP_DIR/.env"
key="${1:-}"
if [ -z "$key" ]; then
  key="$(aws s3api list-objects-v2 --region "$REGION" --bucket "$bucket" --prefix backups/db/ \
    --query 'sort_by(Contents, &LastModified)[-1].Key' --output text)"
  [ -n "$key" ] && [ "$key" != None ] || die "no backups under s3://$bucket/backups/db/"
fi

scratch="ats_restore_$(date -u +%Y%m%d%H%M%S)"
cleanup() { db_psql postgres -c "drop database if exists $scratch with (force)" </dev/null || true; }
trap cleanup EXIT

log "restoring s3://$bucket/$key into the scratch database $scratch"
db_psql postgres -c "create database $scratch" </dev/null
aws s3 cp "s3://$bucket/$key" - --region "$REGION" --only-show-errors | gunzip | db_psql "$scratch" >/dev/null \
  || die "restore failed"

restored="$(db_psql "$scratch" -tA -c 'select count(*) from jobs' </dev/null)"
live_db="$(env_get POSTGRES_DB)"
live="$(db_psql "${live_db:-ats}" -tA -c 'select count(*) from jobs' </dev/null || echo '?')"
[[ "$restored" =~ ^[0-9]+$ ]] || die "could not count jobs in the restored database"
log "jobs: $restored in the backup, $live in the live database"
if [[ "$live" =~ ^[0-9]+$ ]] && [ "$live" -gt 0 ] && [ "$restored" -eq 0 ]; then
  die "the backup has no jobs but the live database has $live"
fi
log "OK: s3://$bucket/$key restores cleanly; dropping $scratch"
