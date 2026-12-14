# Installation Guide

## Prerequisites

- **Node.js** `20+` (LTS `22` recommended)
- **npm** `10+`
- **Python** `3.12+` (for FastAPI control plane service)
- **Docker** `24+` and **Docker Compose** `v2+` (for full stack deployment)

## Local Development Setup

1. Clone the enterprise repository and install packages:

```bash
npm install
```

2. Configure environment variables from the template:

```bash
cp .env.example .env
```

3. Start the ForgeBox Studio runtime on port `3000`:

```bash
npm run dev
```

4. Access the application at `http://localhost:3000`.

## Full Container Stack Setup

```bash
docker compose up -d --build
```

Verify health checks across services:

```bash
docker compose ps
```
