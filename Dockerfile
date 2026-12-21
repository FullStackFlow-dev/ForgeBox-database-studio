# ==============================================================================
# ForgeBox Enterprise Platform - Multi-Stage Production Dockerfile (Bun + Node)
# Uses bun.lock with `bun install --frozen-lockfile` (no artificial package-lock.json).
# Stage 1 (builder): installs dependencies via Bun, type-checks & builds frontend
# Stage 2 (runtime): hardened non-root image bound to dynamic Railway $PORT
# ==============================================================================

FROM oven/bun:1-alpine AS bun-bin

FROM node:22-alpine AS builder

COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /build

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json vite.config.ts index.html server.ts ./
COPY frontend ./frontend
COPY backend ./backend

RUN bun run lint && bun run build

# ------------------------------------------------------------------------------
# Runtime Stage (Hardened, Minimal, Non-Root)
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runtime

COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun

ENV NODE_ENV=production \
    APP_ENV=production \
    APP_PORT=3000 \
    PORT=3000

WORKDIR /app

RUN addgroup -g 10001 -S forgebox && \
    adduser -u 10001 -S forgebox -G forgebox && \
    apk add --no-cache wget ca-certificates

COPY --from=builder /build/package.json ./package.json
COPY --from=builder /build/node_modules ./node_modules
COPY --from=builder /build/dist ./dist
COPY --from=builder /build/server.ts ./server.ts
COPY --from=builder /build/backend ./backend
COPY --from=builder /build/frontend/shared ./frontend/shared

RUN chown -R forgebox:forgebox /app && \
    chmod -R 750 /app

USER forgebox

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'wget --no-verbose --tries=1 --spider "http://127.0.0.1:${PORT:-3000}/api/health" || exit 1'

CMD ["sh", "-c", "exec bun run start"]
