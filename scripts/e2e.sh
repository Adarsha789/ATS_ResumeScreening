#!/usr/bin/env bash
# Build the app, start it against DATABASE_URL (a Postgres you can throw away) and run tests/e2e.
# Usage: DATABASE_URL=postgres://... scripts/e2e.sh   (CI provides a Postgres service)
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL to a disposable Postgres database}"
export PORT="${PORT:-3100}" ENABLE_SEMANTIC="${ENABLE_SEMANTIC:-0}" NEXT_TELEMETRY_DISABLED=1
export IMAGE_TAG="${IMAGE_TAG:-0123456789abcdef0123456789abcdef01234567}"
export SITE_URL="http://localhost:${PORT}" E2E_BASE_URL="http://localhost:${PORT}"
export MEDIA_ROOT="${MEDIA_ROOT:-$(mktemp -d)}"
unset REDIS_URL
[ -d .next/standalone ] && [ "${E2E_SKIP_BUILD:-0}" = 1 ] || npx next build
npm run migrate
cp -r public .next/standalone/ && mkdir -p .next/standalone/.next && cp -r .next/static .next/standalone/.next/
if curl -fsS "http://localhost:${PORT}/healthz" >/dev/null 2>&1; then echo "port ${PORT} is already in use" >&2; exit 1; fi
node .next/standalone/server.js > "${E2E_LOG:-/tmp/iqhire-e2e.log}" 2>&1 &
server=$!
trap 'kill $server 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do
  curl -fsS "http://localhost:${PORT}/healthz" >/dev/null 2>&1 && break
  kill -0 $server 2>/dev/null || { cat "${E2E_LOG:-/tmp/iqhire-e2e.log}" >&2; exit 1; }
  sleep 1
done
npx vitest run --config vitest.e2e.config.ts
