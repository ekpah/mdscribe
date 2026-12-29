# syntax=docker/dockerfile:1
# The self-hosted MDScribe image. Build from the repository root:
#   docker build -f apps/demo/Dockerfile -t mdscribe-demo .
FROM oven/bun:1.5.0-slim AS base
WORKDIR /app

# ---- Pruner ----
FROM base AS pruner
COPY . .
# Only the demo and its workspace packages, with the project's pinned turbo.
RUN bunx --bun "turbo@$(bun -p 'require("./package.json").devDependencies.turbo')" prune demo --docker --out-dir=out

# ---- Builder ----
FROM base AS builder
COPY --from=pruner /app/out/json/ ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile
COPY --from=pruner /app/out/full/ ./
COPY --from=pruner /app/tsconfig.base.json ./tsconfig.base.json
# markdoc-md publishes generated dist entrypoints consumed by the editor and renderer.
RUN bun run --cwd packages/markdoc-md build && bun run --cwd apps/demo build
# PDFium and libvips are native libraries, which the bundled server loads from node_modules.
RUN mkdir -p native/node_modules && cd node_modules \
  && cp -r --parents @llamaindex @img sharp detect-libc semver ../native/node_modules

# ---- Runner ----
FROM base AS runner

ENV NODE_ENV=production
ENV PORT=3000
ENV MDSCRIBE_CONFIG=/config/mdscribe.json
ENV MDSCRIBE_DATA_DIR=/data

COPY --from=builder --chown=bun:bun /app/native/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/apps/demo/dist ./
COPY --from=pruner --chown=bun:bun /app/LICENSE /app/NOTICE /app/THIRD_PARTY_NOTICES.md ./
# Fails the build, not a user's first scan, when a native library misses a file.
RUN bun -e 'await import("sharp"); await import("@llamaindex/liteparse")'

# `docker compose exec mdscribe mdscribe-user password <benutzername>`
RUN printf '#!/bin/sh\nexec bun /app/user.js "$@"\n' > /usr/local/bin/mdscribe-user \
  && chmod +x /usr/local/bin/mdscribe-user \
  && install -d -o bun -g bun /data

USER bun
EXPOSE 3000
VOLUME /data

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["bun", "main.js"]
