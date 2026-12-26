#!/usr/bin/env bash
# Render /opt/ats/app/.env from SSM Parameter Store (/ats/prod/*), then append /opt/ats/image.env.
# Run as ubuntu (deploy.sh does). /opt/ats/fetch-env.sh is a symlink to this file (install.sh makes it).
# Values are written single-quoted so Docker Compose takes them literally (no $ interpolation); a value that holds
# a single quote or a line break is refused.
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

ATS_HOME="${ATS_HOME:-/opt/ats}"
APP_DIR="${APP_DIR:-$ATS_HOME/app}"
REGION="ap-southeast-2"
SSM_PATH="/ats/prod"

log() { printf '%s fetch-env: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# Each parameter becomes NAME='value', NAME being the last path segment.
read -r -d '' TO_DOTENV <<'JQ' || true
.[] | (.[0] | split("/") | last) as $k | .[1] as $v
| if ($k | test("^[A-Za-z_][A-Za-z0-9_]*$") | not) then error("parameter name not usable as a variable: \($k)")
  elif ($v | test("['\n\r]")) then error("\($k): the value holds a single quote or a line break")
  else "\($k)='\($v)'" end
JQ

umask 077
tmp="$(mktemp "$APP_DIR/.env.XXXXXX")"
trap 'rm -f "$tmp"' EXIT

aws ssm get-parameters-by-path --region "$REGION" --path "$SSM_PATH" --recursive --with-decryption \
  --query 'Parameters[].[Name,Value]' --output json | jq -r "$TO_DOTENV" > "$tmp" \
  || die "could not read $SSM_PATH from SSM ($REGION) or turn it into .env (see above); .env left unchanged"

count="$(grep -c . "$tmp" || true)"
[ "$count" -gt 0 ] || die "SSM returned no parameters under $SSM_PATH; .env left unchanged"

if [ -f "$ATS_HOME/image.env" ]; then
  { echo; echo "# from $ATS_HOME/image.env"; cat "$ATS_HOME/image.env"; } >> "$tmp"
fi

# Keep the owner of the app directory (ubuntu) even when run with sudo, so Compose can read the file.
[ "$(id -u)" != 0 ] || chown --reference="$APP_DIR" "$tmp"
chmod 600 "$tmp"
mv -f "$tmp" "$APP_DIR/.env"
trap - EXIT
log "wrote $count settings to $APP_DIR/.env"
