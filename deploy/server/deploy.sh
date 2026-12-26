#!/usr/bin/env bash
# Deploy one release of the app image to this server:   deploy.sh <40-character git sha>
#
# Checks out that commit in /opt/ats/app, points /opt/ats/image.env at ghcr.io/adarsha789/ats-hire:<sha>, renders
# .env from SSM, pulls and starts the stack, and waits up to 5 minutes for every service to be healthy. On failure it
# restores the previous image, git commit and .env, and exits 1. Deploying the sha that is already live only makes
# sure it runs. Run as ubuntu; deploy-watch.sh calls it, and you can run it by hand (see docs/RUNBOOK.md).
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# `git checkout` below can rewrite this file while bash is still reading it, so run from a private copy.
# A change to deploy.sh takes effect from the next deploy.
if [ -z "${ATS_DEPLOY_COPY:-}" ]; then
  copy="$(mktemp "${TMPDIR:-/tmp}/ats-deploy.XXXXXX")"
  cp "$0" "$copy"
  ATS_DEPLOY_COPY="$copy" exec bash "$copy" "$@"
fi
trap 'rm -f "$ATS_DEPLOY_COPY"' EXIT

ATS_HOME="${ATS_HOME:-/opt/ats}"
APP_DIR="${APP_DIR:-$ATS_HOME/app}"
IMAGE="ghcr.io/adarsha789/ats-hire"
KEEP_IMAGES=3
WAIT_SECONDS=300

sha="${1:-}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "usage: deploy.sh <40-character git sha>"

# One deploy at a time (the watcher and a manual run share this lock).
exec 9>"$ATS_HOME/deploy.lock"
if ! flock -n 9; then
  log "another deploy is running; waiting for it (up to 15 minutes)"
  flock -w 900 9 || die "timed out waiting for the deploy lock"
fi

# Both compose files; the awslogs override is missing in commits from before Phase 5 (a rollback can land there).
compose() {
  local files=(-f "$APP_DIR/docker-compose.prod.yml")
  [ -f "$APP_DIR/deploy/server/docker-compose.awslogs.yml" ] \
    && files+=(-f "$APP_DIR/deploy/server/docker-compose.awslogs.yml")
  docker compose --project-directory "$APP_DIR" "${files[@]}" "$@"
}

# Read one variable from an env file (NAME=value or NAME='value').
env_get() { sed -n "s/^$1=//p" "$2" 2>/dev/null | tail -n 1 | sed "s/^'\(.*\)'\$/\1/"; }

write_file() {  # write_file <path> <content>: atomic replace
  local tmp
  tmp="$(mktemp "$1.XXXXXX")"
  printf '%s\n' "$2" > "$tmp"
  mv -f "$tmp" "$1"
}

running_version() {  # the git sha /healthz reports inside the web container
  compose exec -T web node -e \
    "fetch('http://127.0.0.1:3000/healthz').then(r => r.json()).then(b => console.log(b.version), () => process.exit(1))"
}

# Drop old app images: keep the live one, the rollback target and the newest others, KEEP_IMAGES in all.
prune_images() {
  local keep_tags=("$1") left t
  [ "$prev_image" = "$IMAGE" ] && [ "$prev_tag" != "$1" ] && keep_tags+=("$prev_tag")
  left=$((KEEP_IMAGES - ${#keep_tags[@]}))
  while read -r t; do
    [ "$t" = "<none>" ] && continue
    [[ " ${keep_tags[*]} " == *" $t "* ]] && continue
    if [ "$left" -gt 0 ]; then left=$((left - 1)); continue; fi
    log "removing old image $IMAGE:$t"
    docker image rm "$IMAGE:$t" >/dev/null || log "could not remove $IMAGE:$t (still in use?)"
  done < <(docker image ls "$IMAGE" --format '{{.Tag}}')  # newest first
  docker image prune -f >/dev/null || true
}

cur_sha="$(git -C "$APP_DIR" rev-parse HEAD)"
cur_image="$(env_get ECR_IMAGE "$ATS_HOME/image.env")"
cur_tag="$(env_get IMAGE_TAG "$ATS_HOME/image.env")"

if [ "$cur_sha" = "$sha" ] && [ "$cur_image" = "$IMAGE" ] && [ "$cur_tag" = "$sha" ]; then
  log "$sha is already the live release; making sure it runs"
else
  log "deploying $IMAGE:$sha (live: ${cur_image:-?}:${cur_tag:-?} at ${cur_sha:0:12})"
  git -C "$APP_DIR" fetch --quiet origin || die "git fetch failed"
  git -C "$APP_DIR" cat-file -e "$sha^{commit}" 2>/dev/null || die "commit $sha not found on origin"
  # Remember what runs now, so a failed deploy (or a later manual rollback) can return to it.
  cp -p "$ATS_HOME/image.env" "$ATS_HOME/previous-image.env"
  cp -p "$APP_DIR/.env" "$ATS_HOME/previous.env"
  write_file "$ATS_HOME/previous-tag" "$cur_tag"
  write_file "$ATS_HOME/previous-sha" "$cur_sha"
fi

prev_image="$(env_get ECR_IMAGE "$ATS_HOME/previous-image.env")"
prev_tag="$(cat "$ATS_HOME/previous-tag" 2>/dev/null || true)"
prev_sha="$(cat "$ATS_HOME/previous-sha" 2>/dev/null || true)"

# Every step ends in `|| return 1`: errexit does not apply inside a function called from `if`.
release() {
  git -C "$APP_DIR" checkout --quiet --detach "$sha" || return 1
  write_file "$ATS_HOME/image.env" "ECR_IMAGE=$IMAGE
IMAGE_TAG=$sha" || return 1
  "$APP_DIR/deploy/server/fetch-env.sh" || return 1
  log "pulling web and worker"
  compose pull --quiet web worker || return 1
  log "starting; waiting up to ${WAIT_SECONDS}s for every service to be healthy"
  compose up -d --wait --wait-timeout "$WAIT_SECONDS" || return 1
  local v
  v="$(running_version)" || return 1
  [ "$v" = "$sha" ] || { log "web reports version '$v', expected $sha"; return 1; }
}

rollback() {
  if [ -z "$prev_sha" ] || [ -z "$prev_tag" ]; then
    log "ERROR: no previous release recorded; nothing to roll back to"
    return 1
  fi
  log "ROLLING BACK to ${prev_image}:${prev_tag} at ${prev_sha:0:12}"
  cp -p "$ATS_HOME/previous-image.env" "$ATS_HOME/image.env"
  cp -p "$ATS_HOME/previous.env" "$APP_DIR/.env"
  git -C "$APP_DIR" checkout --quiet --detach "$prev_sha" || { log "ERROR: git checkout $prev_sha failed"; return 1; }
  compose up -d --wait --wait-timeout "$WAIT_SECONDS" \
    || { log "ERROR: the rolled-back release is not healthy either; check: docker compose ps"; return 1; }
  log "rolled back; ${prev_image}:${prev_tag} is running"
}

if release; then
  prune_images "$sha"
  log "OK: $IMAGE:$sha is live"
else
  log "ERROR: deploy of $sha failed"
  compose ps || true
  rollback || true
  exit 1
fi
