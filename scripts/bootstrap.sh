#!/usr/bin/env bash
set -euo pipefail

echo "[ForgeBox Enterprise] Installing dependencies..."
npm ci

echo "[ForgeBox Enterprise] Running TypeScript verification..."
npm run lint

echo "[ForgeBox Enterprise] Running automated unit tests..."
npm run test

echo "[ForgeBox Enterprise] Building production assets..."
npm run build

echo "[ForgeBox Enterprise] Bootstrap complete."
