# IQ Hire: one image for the Next.js web app and the scoring worker.
# Base image pinned by digest (node 22.24.0, Debian bookworm slim). Bump both together.
ARG NODE_IMAGE=node:22.24.0-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

# ---- build: dependencies, the app, the worker bundle and the embedding model ----
FROM ${NODE_IMAGE} AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
# .npmrc skips onnxruntime-node's GPU download (CPU only; no extra network dependency at install).
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# Bake the embedding model into the image (and prove it runs) so production never downloads it.
RUN MODEL_CACHE_DIR=/opt/models node dist/fetch-model.mjs
# onnxruntime-node ships every platform; keep the CPU build for linux/x64 only.
RUN cd node_modules/onnxruntime-node/bin/napi-v6 \
 && find . -mindepth 2 -maxdepth 2 -type d ! -path ./linux/x64 -exec rm -rf {} + \
 && rm -f linux/x64/libonnxruntime_providers_cuda.so linux/x64/libonnxruntime_providers_tensorrt.so

# ---- runtime ----
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MODEL_CACHE_DIR=/opt/models \
    HF_HUB_OFFLINE=1 \
    MEDIA_ROOT=/data/media
# Debian security fixes released after the base image was built, and no package managers at runtime: the npm,
# corepack and yarn bundled with the base image are never used by the app and only add vulnerable code.
# APT_REFRESH changes this layer's cache key: CI passes the ISO week, so a cached layer is at most a week old
# and new security fixes are picked up even when nothing else changed.
ARG APT_REFRESH=none
RUN echo "apt refresh: ${APT_REFRESH}" \
 && apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
 && mkdir -p /data/media && chown node:node /data/media
WORKDIR /app
# Next.js standalone server (only the packages it traced), its static files, migrations and the worker bundle.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/dist ./dist
# Loaded at runtime by the embedding code; the tracer does not see the native binding.
COPY --from=build --chown=node:node /app/node_modules/@huggingface/transformers ./node_modules/@huggingface/transformers
COPY --from=build --chown=node:node /app/node_modules/onnxruntime-node ./node_modules/onnxruntime-node
COPY --from=build --chown=node:node /app/node_modules/onnxruntime-common ./node_modules/onnxruntime-common
COPY --from=build --chown=node:node /opt/models /opt/models
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint
USER node
EXPOSE 3000

# Web healthcheck; compose overrides it for the worker.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

ENTRYPOINT ["entrypoint"]
CMD ["web"]
