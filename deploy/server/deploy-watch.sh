#!/usr/bin/env bash
# Pull-based deploy: run every 2 minutes by ats-deploy-watch.timer (as ubuntu; logs go to the journal:
# journalctl -u ats-deploy-watch). Reads ghcr.io/adarsha789/ats-hire:prod anonymously and, when its digest differs
# from /opt/ats/deployed-digest, runs deploy.sh with the git sha from the image's org.opencontainers.image.revision
# label. Does nothing while /opt/ats/deploy-paused exists. A digest whose deploy failed is recorded in
# /opt/ats/failed-digest and skipped until :prod moves again (delete that file to retry).
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

# Everything is inside main, which bash reads whole before running: deploy.sh checks out a new commit and may
# rewrite this file while it runs.
main() {
  local ats_home="${ATS_HOME:-/opt/ats}"
  local app_dir="${APP_DIR:-$ats_home/app}"
  local repo="adarsha789/ats-hire" ref="prod" registry="https://ghcr.io"
  local token code digest platform_digest config_digest sha
  log() { printf '%s deploy-watch: %s\n' "$(date -u +%FT%TZ)" "$*"; }

  if [ -e "$ats_home/deploy-paused" ]; then
    log "paused: $ats_home/deploy-paused exists"
    return 0
  fi

  tmp="$(mktemp -d)"  # global, not local: the EXIT trap runs after main has returned
  trap 'rm -rf "${tmp:-}"' EXIT

  # Anonymous pull token (public package).
  code="$(curl -sS -o "$tmp/token" -w '%{http_code}' "$registry/token?scope=repository:$repo:pull")" \
    || { log "ERROR: ghcr.io not reachable"; return 1; }
  case "$code" in
    200) ;;
    401|403|404) log "no public image ghcr.io/$repo yet (token: HTTP $code); nothing to deploy"; return 0 ;;
    *) log "ERROR: token request failed with HTTP $code"; return 1 ;;
  esac
  token="$(jq -r '.token // empty' "$tmp/token")"
  [ -n "$token" ] || { log "ERROR: no token in the ghcr.io answer"; return 1; }

  get() {  # get <path> <out> [accept]: prints the HTTP status
    local args=(-sS -L -o "$2" -D "$2.headers" -w '%{http_code}' -H "Authorization: Bearer $token")
    if [ -n "${3:-}" ]; then args+=(-H "Accept: $3"); fi
    curl "${args[@]}" "$registry/v2/$repo/$1"
  }
  local accept_any="application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json"
  accept_any+=",application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json"

  code="$(get "manifests/$ref" "$tmp/top" "$accept_any")" || { log "ERROR: ghcr.io not reachable"; return 1; }
  case "$code" in
    200) ;;
    401|403|404) log "no public ghcr.io/$repo:$ref yet (HTTP $code: missing or still private); nothing to deploy"
                 return 0 ;;
    *) log "ERROR: manifest request failed with HTTP $code"; return 1 ;;
  esac
  digest="$(tr -d '\r' < "$tmp/top.headers" | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: *//p' | tail -n 1)"
  [ -n "$digest" ] || digest="sha256:$(sha256sum "$tmp/top" | cut -d' ' -f1)"

  [ "$digest" = "$(cat "$ats_home/deployed-digest" 2>/dev/null || true)" ] && return 0
  if [ "$digest" = "$(cat "$ats_home/failed-digest" 2>/dev/null || true)" ]; then
    log "skipping $digest: its deploy failed (delete $ats_home/failed-digest to retry)"
    return 0
  fi

  # A multi-platform index points at one manifest per platform: take linux/amd64.
  if jq -e '.manifests' "$tmp/top" >/dev/null; then
    platform_digest="$(jq -r '[.manifests[] | select(.platform.os == "linux" and .platform.architecture == "amd64")][0].digest // empty' "$tmp/top")"
    [ -n "$platform_digest" ] || { log "ERROR: $ref has no linux/amd64 image"; return 1; }
    code="$(get "manifests/$platform_digest" "$tmp/image" "application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json")"
    [ "$code" = 200 ] || { log "ERROR: platform manifest: HTTP $code"; return 1; }
  else
    cp "$tmp/top" "$tmp/image"
  fi
  config_digest="$(jq -r '.config.digest // empty' "$tmp/image")"
  [ -n "$config_digest" ] || { log "ERROR: image manifest has no config"; return 1; }
  code="$(get "blobs/$config_digest" "$tmp/config")"
  [ "$code" = 200 ] || { log "ERROR: image config: HTTP $code"; return 1; }
  sha="$(jq -r '.config.Labels["org.opencontainers.image.revision"] // empty' "$tmp/config")"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] \
    || { log "ERROR: $ref ($digest) has no usable org.opencontainers.image.revision label: '$sha'"; return 1; }

  log "new $ref image $digest (commit $sha); deploying"
  if "$app_dir/deploy/server/deploy.sh" "$sha"; then
    printf '%s\n' "$digest" > "$ats_home/deployed-digest"
    rm -f "$ats_home/failed-digest"
    log "deployed $digest"
  else
    printf '%s\n' "$digest" > "$ats_home/failed-digest"
    log "ERROR: deploy of $sha failed; not retrying this digest"
    return 1
  fi
}

main "$@"
exit
