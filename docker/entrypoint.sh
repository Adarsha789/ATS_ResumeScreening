#!/bin/sh
# web: migrate, then serve. worker: score applications from the queue. Admin commands run as one-off containers:
#   docker compose run --rm web create-admin <email> ["Full name"]
#   docker compose run --rm web totp-enroll <email> [--name phone] [--replace]
set -e

migrate() {
  tries=0
  until node dist/migrate.mjs; do
    tries=$((tries + 1))
    [ "$tries" -ge 30 ] && { echo "database not reachable" >&2; exit 1; }
    echo "waiting for the database..."
    sleep 2
  done
}

case "$1" in
  web)
    migrate
    exec node server.js
    ;;
  worker)
    exec node dist/worker.mjs
    ;;
  migrate)
    migrate
    ;;
  create-admin|totp-enroll)
    cmd="$1"
    shift
    exec node "dist/$cmd.mjs" "$@"
    ;;
  *)
    exec "$@"
    ;;
esac
