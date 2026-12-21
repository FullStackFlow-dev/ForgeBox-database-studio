#!/usr/bin/env bash
set -euo pipefail

echo "[ForgeBox Enterprise] Installing dependencies with Bun..."
bun install --frozen-lockfile

echo "[ForgeBox Enterprise] Running TypeScript verification..."
bun run lint

echo "[ForgeBox Enterprise] Running automated tests..."
bun run test

echo "[ForgeBox Enterprise] Building production assets..."
bun run build

echo "[ForgeBox Enterprise] Bootstrap complete."
