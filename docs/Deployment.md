# Enterprise Deployment Guide

## 1. Docker Multi-Stage Build

Build the hardened production image:

```bash
docker build -t forgebox-enterprise:26.3.0 .
```

The image executes `npm run lint`, `npm run test`, and `npm run build` in the `builder` stage and produces a minimal non-root `runtime` image exposing port `3000` with built-in `HEALTHCHECK`.

## 2. Docker Compose Stack

```bash
docker compose --env-file .env.production up -d
```

Services deployed:
- `nginx`: Edge TLS/HTTP proxy (`80`, `443`)
- `frontend`: ForgeBox Studio server & UI (`3000`)
- `backend`: FastAPI control plane API (`8000`)
- `postgres`: PostgreSQL 17 persistent metadata store
- `redis`: Redis 7.4 distributed cache & session layer
- `minio`: S3-compatible object storage for lakehouse artifacts

## 3. Kubernetes Deployment

Apply manifests in order after populating Secrets via Vault or SealedSecrets:

```bash
kubectl create namespace forgebox
kubectl apply -f deployments/kubernetes/configmap.yaml
kubectl apply -f deployments/kubernetes/secret.yaml
kubectl apply -f deployments/kubernetes/postgres-statefulset.yaml
kubectl apply -f deployments/kubernetes/redis-deployment.yaml
kubectl apply -f deployments/kubernetes/backend-deployment.yaml
kubectl apply -f deployments/kubernetes/frontend-deployment.yaml
kubectl apply -f deployments/kubernetes/ingress.yaml
```
