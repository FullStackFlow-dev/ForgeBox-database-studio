# ==============================================================================
# ForgeBox Database Studio - Portable Multi-Stage Dockerfile (Cloud Run & VPS)
# Single lightweight service tuned for Google Cloud Run Free Tier (PORT=8080)
# and reusable as-is with Docker Compose on any VPS.
# Zero hardcoded secrets: inject CONNECTION_SECRET_KEY / DATABASE_URL at runtime.
# ==============================================================================

FROM oven/bun:1-alpine AS bun-bin

FROM node:22-alpine AS builder

COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /build

# Install locked dependencies using Bun (matches repository bun.lock)
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json vite.config.ts index.html server.ts ./
COPY frontend ./frontend
COPY backend ./backend

# Type-check and build SPA bundle (includes the 59 local /drivers/*.svg logos in dist/drivers/)
RUN bun run lint && bun run build

# ------------------------------------------------------------------------------
# Runtime Stage (Minimal, Non-Root, No Bun binary, No Jupyter Gateway by default)
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runtime

ENV NODE_ENV=production \
    APP_ENV=production \
    ALLOW_SQLITE_FALLBACK=false \
    APP_PORT=8080 \
    PORT=8080 \
    NOTEBOOK_KERNEL_MODE=mock_sql

WORKDIR /app

RUN addgroup -g 10001 -S forgebox && \
    adduser -u 10001 -S forgebox -G forgebox && \
    apk add --no-cache wget ca-certificates && \
    mkdir -p /app/.data && \
    chown -R forgebox:forgebox /app

# Copy only runtime artifacts with direct ownership (avoids duplicate chown layer)
COPY --chown=forgebox:forgebox --from=builder /build/package.json ./package.json
COPY --chown=forgebox:forgebox --from=builder /build/node_modules ./node_modules
COPY --chown=forgebox:forgebox --from=builder /build/dist ./dist
COPY --chown=forgebox:forgebox --from=builder /build/server.ts ./server.ts
COPY --chown=forgebox:forgebox --from=builder /build/backend ./backend
COPY --chown=forgebox:forgebox --from=builder /build/frontend/shared ./frontend/shared

USER forgebox

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'wget --no-verbose --tries=1 --spider "http://127.0.0.1:${PORT:-8080}/api/health" || exit 1'

# Exec Node directly for clean SIGTERM handling on Cloud Run and Docker VPS
CMD ["node", "node_modules/tsx/dist/cli.mjs", "server.ts"]
