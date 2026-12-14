#!/usr/bin/env bash
set -euo pipefail

echo "[ForgeBox Enterprise] Verifying release readiness..."
npm run lint
npm run test
npm run build

if [ -f "docker-compose.yml" ] && [ -f "Dockerfile" ]; then
  echo "[ForgeBox Enterprise] Container definitions verified."
fi
