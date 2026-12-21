# ==============================================================================
# ForgeBox Enterprise Backend (FastAPI + Gunicorn + Uvicorn Workers)
# ==============================================================================

FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /build

RUN apt-get update && \
    apt-get install -y --no-install-recommends build-essential libpq-dev && \
    rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --prefix=/install -r requirements.txt

# ------------------------------------------------------------------------------
# Runtime Stage (Non-Root, Hardened)
# ------------------------------------------------------------------------------
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_PORT=8000 \
    PORT=8000 \
    FORGEBOX_PY_ENV=/opt/forgebox_packages \
    NOTEBOOK_KERNEL_MODE=local_python \
    WEB_CONCURRENCY=1

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends libpq5 curl && \
    rm -rf /var/lib/apt/lists/* && \
    addgroup --gid 10001 --system forgebox && \
    adduser --uid 10001 --system --ingroup forgebox forgebox && \
    mkdir -p /opt/forgebox_packages && \
    chown -R forgebox:forgebox /opt/forgebox_packages

COPY --from=builder /install /usr/local
COPY backend /app

RUN chown -R forgebox:forgebox /app && \
    chmod -R 750 /app

USER forgebox

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT:-8000}/health" || exit 1

CMD ["sh", "-c", "exec gunicorn app.main:app -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:${PORT:-8000} --workers ${WEB_CONCURRENCY:-1} --graceful-timeout 30 --access-logfile - --error-logfile -"]
