#!/usr/bin/env bash
# One-time (and safe to re-run) server setup for the pull-based deploy:   sudo /opt/ats/app/deploy/server/install.sh
#  - checks the prerequisites and stops with a clear message if one is missing
#  - installs and enables ats-deploy-watch.timer (systemd, runs as ubuntu)
#  - points /opt/ats/fetch-env.sh at the repo script (symlink; an old regular file is kept as .bak)
#  - makes ubuntu's crontab run the repo backup.sh at 02:30, replacing any other backup.sh line (exactly one line)
# It never stops or restarts the running containers.
set -euo pipefail
export PATH="/snap/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

ATS_HOME="/opt/ats"
APP_DIR="$ATS_HOME/app"
HERE="$APP_DIR/deploy/server"
USER_NAME="ubuntu"
UNITS=(ats-deploy-watch.service ats-deploy-watch.timer)
CRON_LINE="30 2 * * * $HERE/backup.sh >> $ATS_HOME/backup.log 2>&1"

changed=()
note() { changed+=("$*"); }
die() { echo "install: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run with sudo: sudo $HERE/install.sh"

# ---- prerequisites (all reported at once) ----
missing=()
id "$USER_NAME" >/dev/null 2>&1 || missing+=("user $USER_NAME")
command -v docker >/dev/null || missing+=("docker (Docker Engine, from get.docker.com)")
docker compose version >/dev/null 2>&1 || missing+=("the docker compose plugin")
docker buildx version >/dev/null 2>&1 || missing+=("the docker buildx plugin")
command -v aws >/dev/null || missing+=("the AWS CLI v2 (snap install aws-cli --classic; expected at /snap/bin/aws)")
for tool in jq curl flock git gzip crontab systemctl; do
  command -v "$tool" >/dev/null || missing+=("$tool")
done
grep -qx docker < <(id -nG "$USER_NAME" 2>/dev/null | tr ' ' '\n') \
  || missing+=("$USER_NAME in the docker group (usermod -aG docker $USER_NAME, then log in again)")
[ -d "$APP_DIR/.git" ] || missing+=("the repo clone at $APP_DIR")
[ "$(stat -c %U "$APP_DIR" 2>/dev/null)" = "$USER_NAME" ] || missing+=("$APP_DIR owned by $USER_NAME")
runuser -u "$USER_NAME" -- test -w "$ATS_HOME" || missing+=("$ATS_HOME writable by $USER_NAME")
[ -f "$ATS_HOME/image.env" ] || missing+=("$ATS_HOME/image.env (ECR_IMAGE=..., IMAGE_TAG=...)")
for f in deploy-watch.sh deploy.sh fetch-env.sh backup.sh "${UNITS[@]}"; do
  [ -f "$HERE/$f" ] || missing+=("$HERE/$f (is $APP_DIR on a commit with deploy/server?)")
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo "install: missing prerequisites, nothing was changed:" >&2
  printf '  - %s\n' "${missing[@]}" >&2
  exit 1
fi

# ---- systemd units ----
units_changed=0
for unit in "${UNITS[@]}"; do
  if ! cmp -s "$HERE/$unit" "/etc/systemd/system/$unit"; then
    install -m 0644 -o root -g root "$HERE/$unit" "/etc/systemd/system/$unit"
    note "installed /etc/systemd/system/$unit"
    units_changed=1
  fi
done
[ "$units_changed" = 0 ] || systemctl daemon-reload
if ! systemctl is-enabled --quiet ats-deploy-watch.timer || ! systemctl is-active --quiet ats-deploy-watch.timer; then
  systemctl enable --now ats-deploy-watch.timer >/dev/null 2>&1
  note "enabled and started ats-deploy-watch.timer"
fi

# ---- /opt/ats/fetch-env.sh -> repo script ----
link="$ATS_HOME/fetch-env.sh"
if [ "$(readlink "$link" 2>/dev/null)" != "$HERE/fetch-env.sh" ]; then
  if [ -e "$link" ] && [ ! -L "$link" ]; then
    backup="$link.bak-$(date +%Y%m%d%H%M%S)"
    mv "$link" "$backup"
    note "kept the old $link as $backup"
  fi
  ln -sfn "$HERE/fetch-env.sh" "$link"
  chown -h "$USER_NAME:$USER_NAME" "$link"
  note "$link -> $HERE/fetch-env.sh"
fi

# ---- crontab: exactly one backup line ----
current="$(crontab -u "$USER_NAME" -l 2>/dev/null || true)"
desired="$( { printf '%s\n' "$current" | grep -v 'backup\.sh' | sed '/^$/d' || true; printf '%s\n' "$CRON_LINE"; } )"
if [ "$current" != "$desired" ]; then
  printf '%s\n' "$desired" | crontab -u "$USER_NAME" -
  note "crontab of $USER_NAME: backup line is now: $CRON_LINE"
fi

# ---- summary ----
if [ "${#changed[@]}" -eq 0 ]; then
  echo "install: everything was already in place; nothing changed"
else
  echo "install: changed:"
  printf '  - %s\n' "${changed[@]}"
fi
echo "install: the running containers were not touched. Watch the deploy check with: journalctl -u ats-deploy-watch -f"
