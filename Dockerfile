# syntax=docker/dockerfile:1
# ---- Base ----
FROM oven/bun:1.4.5-slim AS base

# ---- Pruner ----
FROM base AS pruner
WORKDIR /app

COPY . .

# Generate a pruned monorepo containing only app + its transitive workspace deps.
# Use the project's pinned version so the lockfile parser cannot drift from CI.
RUN bunx --bun "turbo@$(bun -p 'require("./package.json").devDependencies.turbo')" prune app --docker --out-dir=out \
  && bunx --bun "turbo@$(bun -p 'require("./package.json").devDependencies.turbo')" prune @repo/database --docker --out-dir=out-db

# ---- Dependencies ----
FROM base AS deps
WORKDIR /app

# Install dependencies from the pruned workspace manifests only. The cache
# mount keeps Bun's package cache between builds on the same Docker host.
COPY --from=pruner /app/out/json/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile

# ---- Migration dependencies ----
# The runtime image only needs drizzle-kit and the database driver for the
# post-deploy `cd /app/packages/database && bun run migrate` hook, not the
# app's full dependency tree (~90 MB instead of ~1.2 GB).
FROM base AS migrator
WORKDIR /app
COPY --from=pruner /app/out-db/json/ ./
RUN printf '[install]\nlinker = "hoisted"\n' > bunfig.toml
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --filter @repo/database --filter '!./' \
  && rm -rf node_modules/@repo

# ---- Workspace packages ----
FROM base AS packages
WORKDIR /app

# Copy the whole deps workspace, not just root node_modules: bun nests
# conflicting dependency versions into per-workspace node_modules, which a
# root-only copy would drop.
COPY --from=deps /app ./
COPY --from=pruner /app/out/full/ ./
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json

# markdoc-md publishes generated dist entrypoints consumed by the app.
RUN cd packages/markdoc-md && bun run build

# ---- Builder ----
# Use Node for Next.js build compatibility (Next 16 build workers rely on
# worker_threads options that Bun doesn't fully implement yet).
FROM node:24.22.3-slim AS builder
WORKDIR /app

# Copy the whole deps workspace (see packages stage above).
COPY --from=deps /app ./
COPY --from=pruner /app/out/full/ ./
# Turborepo does not include root configs that workspace tsconfigs extend.
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json
COPY --from=packages /app/packages/markdoc-md/dist ./packages/markdoc-md/dist

ENV SKIP_ENV_VALIDATION=1
ENV NODE_ENV=production
ENV NODE_OPTIONS="--max-old-space-size=3072"

ARG NEXT_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_BASE_URL=${NEXT_PUBLIC_BASE_URL}

# Build only the app (docs is deployed separately).
# Run Next directly under Node to avoid Bun worker_threads build issues.
# Turbopack's production output ships its hashed externals as symlinks in
# .next/node_modules, which the Bun runner resolves; only `next dev` creates
# them late, so development stays on Webpack. The cache mount keeps Turbopack's
# build cache between builds on the same Docker host.
# Page collection imports the DB client, but must not connect to a real database.
# Scope the placeholder to this command; runtime still requires its own database URL.
RUN --mount=type=cache,target=/app/apps/app/.next/cache \
    cd apps/app && POSTGRES_DATABASE_URL=postgres://build:build@127.0.0.1:1/build \
    node ../../node_modules/next/dist/bin/next build --turbopack

# ---- Runner ----
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
# Docker auto-sets HOSTNAME to the container ID; Next.js standalone binds to
# `process.env.HOSTNAME || '0.0.0.0'`, so without this the server only listens
# on the container's eth0 IP and the loopback healthcheck fails.
ENV HOSTNAME=0.0.0.0

RUN apt-get update \
  && apt-get install -y --no-install-recommends curl \
  && rm -rf /var/lib/apt/lists/*

# Copy standalone server output as the non-root runtime user
COPY --from=builder --chown=bun:bun /app/apps/app/.next/standalone ./

# Copy static assets (not included in standalone output)
COPY --from=builder --chown=bun:bun /app/apps/app/.next/static ./apps/app/.next/static

# Copy public files
COPY --from=builder --chown=bun:bun /app/apps/app/public ./apps/app/public

# Include project and third-party licensing materials in every runtime image.
COPY --from=pruner --chown=bun:bun /app/LICENSE ./LICENSE
COPY --from=pruner --chown=bun:bun /app/NOTICE ./NOTICE
COPY --from=pruner --chown=bun:bun /app/THIRD_PARTY_NOTICES.md ./THIRD_PARTY_NOTICES.md

# Keep the database package plus its migration dependencies in the runtime
# image so Coolify can run the post-deploy Drizzle migration hook. They live in
# the package's own node_modules so they cannot replace packages traced into
# the standalone server.
COPY --from=pruner --chown=bun:bun /app/packages/database ./packages/database
COPY --from=migrator --chown=bun:bun /app/node_modules ./packages/database/node_modules
EXPOSE 3000

USER bun

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD curl --fail --silent --show-error --max-time 5 http://127.0.0.1:3000/api/healthcheck || exit 1

CMD ["bun", "apps/app/server.js"]
