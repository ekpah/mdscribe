# syntax=docker/dockerfile:1
# The self-hosted MDScribe image. Build from the repository root:
#   docker build -f apps/demo/Dockerfile -t mdscribe-demo .
FROM oven/bun:1.4.5-slim AS base

# ---- Pruner ----
FROM base AS pruner
WORKDIR /app
COPY . .
# Only the demo and its workspace packages, with the project's pinned turbo.
RUN bunx --bun "turbo@$(bun -p 'require("./package.json").devDependencies.turbo')" prune demo --docker --out-dir=out

# ---- Dependencies ----
FROM base AS deps
WORKDIR /app
COPY --from=pruner /app/out/json/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

# ---- Workspace packages and the user command ----
FROM base AS packages
WORKDIR /app
COPY --from=deps /app ./
COPY --from=pruner /app/out/full/ ./
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json
# markdoc-md publishes generated dist entrypoints consumed by the editor and renderer.
RUN cd packages/markdoc-md && bun run build
# The standalone server has no package scripts, so the user command ships as one file.
RUN bun build apps/demo/scripts/user.ts --target=bun --outfile=/app/user.js

# ---- Builder ----
# Next 16 build workers need Node's worker_threads.
FROM node:24.22.3-slim AS builder
WORKDIR /app
COPY --from=deps /app ./
COPY --from=pruner /app/out/full/ ./
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json
COPY --from=packages /app/packages/markdoc-md/dist ./packages/markdoc-md/dist
ENV SKIP_ENV_VALIDATION=1
ENV NODE_ENV=production
RUN --mount=type=cache,target=/app/apps/demo/.next/cache \
    cd apps/demo && node ../../node_modules/next/dist/bin/next build --turbopack

# ---- Runner ----
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# Docker sets HOSTNAME to the container ID; the standalone server must listen on every interface.
ENV HOSTNAME=0.0.0.0
ENV MDSCRIBE_CONFIG=/config/mdscribe.json
ENV MDSCRIBE_DATA_DIR=/data

COPY --from=builder --chown=bun:bun /app/apps/demo/.next/standalone ./
COPY --from=builder --chown=bun:bun /app/apps/demo/.next/static ./apps/demo/.next/static
COPY --from=packages --chown=bun:bun /app/user.js ./user.js
COPY --from=pruner --chown=bun:bun /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md ./

# `docker compose exec mdscribe mdscribe-user password <benutzername>`
RUN printf '#!/bin/sh\nexec bun /app/user.js "$@"\n' > /usr/local/bin/mdscribe-user \
  && chmod +x /usr/local/bin/mdscribe-user \
  && install -d -o bun -g bun /data

USER bun
EXPOSE 3000
VOLUME /data

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["bun", "apps/demo/server.js"]
