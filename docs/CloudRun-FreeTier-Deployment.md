# Déploiement ForgeBox Database Studio — Google Cloud Run (Free Tier) & Migration VPS

Ce guide décrit le déploiement d'un **service unique portable** sur **Google Cloud Run** dans les limites du *Free Tier* (sans `jupyter-gateway` actif par défaut ni Cloud SQL payant), puis sa migration directe vers un VPS **Docker Compose**.

---

## 1. Architecture & éléments préservés

- **Conteneur unique** (`Dockerfile` multi-stage Node 22 + Bun build-only) : sert le frontend Vite (`dist/`, incluant les **59 logos locaux `/drivers/*.svg`**) et l'API Express (`/api/...`, module *Notebooks*) sur le port dynamique `process.env.PORT` (défaut `8080`).
- **Variables frontend / sécurité préservées** : `VITE_API_URL`, routes `/api/...`, `AUTH_MODE`, thème clair/sombre (`fb_theme_mode`).
- **Healthchecks** : `/api/health` et `/health` répondent en `200 OK` avec l'état de stockage (`storage_mode`).
- **Zéro secret dans l'image** : `CONNECTION_SECRET_KEY` et `DATABASE_URL` (optionnel) sont injectés au runtime via Cloud Run Secret Manager (ou `.env` sur VPS).
- **Sobriété Free Tier** : `--min-instances 0`, `--max-instances 1`, `--cpu 1`, `--memory 512Mi` (ou `1Gi`), `NOTEBOOK_KERNEL_MODE=mock_sql` (pas de `jupyter-gateway` actif par défaut).

---

## 2. Modes de stockage (`storage_mode`) & persistance Free Tier

| Contexte | Configuration | `storage_mode` (`/api/health`) | Comportement |
| --- | --- | --- | --- |
| Production / Cloud Run / VPS | `DATABASE_URL` ou `POSTGRES_URL` définie | `persistent` | Persistance PostgreSQL durable (secrets chiffrés au repos). |
| Développement local uniquement | Sans URL Postgres + `NODE_ENV=development` (ou `APP_ENV=dev` / `ALLOW_SQLITE_FALLBACK=true` hors prod/Vercel) | `sqlite_local` | Fallback SQLite local `.data/forgebox-dev.sqlite` (ignoré par Git). |
| Cloud Run / Vercel / Prod sans DB | Sans URL Postgres + `NODE_ENV=production` ou `VERCEL=1` | `ephemeral` | Refuse tout fallback SQLite silencieux. Avertissement non-bloquant au chargement ; `POST /api/connections/test` reste fonctionnel. |

### Choisir la persistance sur le Free Tier (sans Cloud SQL payant)

- **Option 1 — Mode `ephemeral` (0 €/mois, aucune DB à gérer)** : idéal pour tester, explorer et utiliser `POST /api/connections/test` sans base managée payante. Les connexions/notebooks enregistrés ne survivent pas au redémarrage du conteneur.
- **Option 2 — Mode `persistent` via PostgreSQL externe gratuit ou existant (recommandé pour usage durable)** : fournissez une URL PostgreSQL (ex. instance gratuite Neon/Supabase ou votre propre serveur VPS) dans Secret Manager (`forgebox-database-url`). Aucune instance Cloud SQL payante n'est créée par défaut.

> **Migrations portables :** `backend/migrations/*.sql` utilise du SQL neutre sans syntaxe propriétaire, vérifié par somme de contrôle via `fb_schema_migrations` sur SQLite (dev) et PostgreSQL (prod).

---

## 3. Préparation des secrets (Secret Manager)

```bash
export PROJECT_ID="votre-projet-gcp"
export REGION="europe-west1"
export SERVICE_NAME="forgebox-studio"
export REPO_NAME="forgebox"

gcloud config set project "$PROJECT_ID"
gcloud services enable \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com

# Clé de chiffrement des identifiants/URI au repos (32 octets aléatoires)
openssl rand -base64 32 | gcloud secrets create forgebox-connection-key --data-file=-

# Optionnel : URL PostgreSQL externe gratuite/existante pour activer storage_mode=persistent
# printf '%s' 'postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require' | \
#   gcloud secrets create forgebox-database-url --data-file=-
```

---

## 4. Build & déploiement sur Google Cloud Run (Free Tier)

### Option A — Déploiement direct depuis le dépôt (`--source .`)

```bash
gcloud run deploy "$SERVICE_NAME" \
  --source . \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --cpu 1 \
  --memory 512Mi \
  --min-instances 0 \
  --max-instances 1 \
  --concurrency 80 \
  --timeout 60 \
  --set-env-vars "NODE_ENV=production,APP_ENV=production,ALLOW_SQLITE_FALLBACK=false,AUTH_MODE=none,NOTEBOOK_KERNEL_MODE=mock_sql" \
  --set-secrets "CONNECTION_SECRET_KEY=forgebox-connection-key:latest"
```

> Ajoutez `,DATABASE_URL=forgebox-database-url:latest` à `--set-secrets` pour activer `storage_mode=persistent`. Passez `--memory 1Gi` si vous souhaitez davantage de marge RAM.

### Option B — Build/Push via Artifact Registry puis déploiement

```bash
# 1. Créer le dépôt Artifact Registry (une seule fois)
gcloud artifacts repositories create "$REPO_NAME" \
  --repository-format=docker \
  --location="$REGION" \
  --description="ForgeBox Database Studio images"

# 2. Construire et pousser l'image (Cloud Build distant ou Docker local)
export IMAGE_URI="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO_NAME}/${SERVICE_NAME}:v1"
gcloud builds submit --tag "$IMAGE_URI" .
# Alternative locale :
#   gcloud auth configure-docker "${REGION}-docker.pkg.dev"
#   docker build -t "$IMAGE_URI" . && docker push "$IMAGE_URI"

# 3. Déployer l'image
gcloud run deploy "$SERVICE_NAME" \
  --image "$IMAGE_URI" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --cpu 1 \
  --memory 512Mi \
  --min-instances 0 \
  --max-instances 1 \
  --concurrency 80 \
  --timeout 60 \
  --set-env-vars "NODE_ENV=production,APP_ENV=production,ALLOW_SQLITE_FALLBACK=false,AUTH_MODE=none,NOTEBOOK_KERNEL_MODE=mock_sql" \
  --set-secrets "CONNECTION_SECRET_KEY=forgebox-connection-key:latest"
```

### Option C — Manifeste déclaratif (`deployments/cloudrun/service.yaml`)

Après avoir remplacé `PROJECT_ID`, `REGION` et `IMAGE_TAG` dans `deployments/cloudrun/service.yaml` :

```bash
gcloud run services replace deployments/cloudrun/service.yaml --region "$REGION"
```

### Accès public vs privé (IAM)

- **Accès public web** : `--allow-unauthenticated` (adapté si `AUTH_MODE=local` ou `oidc` protège l'application).
- **Accès privé IAM** : remplacez par `--no-allow-unauthenticated`, puis autorisez un utilisateur ou un compte de service :
  ```bash
  gcloud run services add-iam-policy-binding "$SERVICE_NAME" \
    --region="$REGION" \
    --member="user:votre-email@domaine.tld" \
    --role="roles/run.invoker"
  ```

### Vérifications post-déploiement & test Docker local

```bash
# Test Docker local (même image que Cloud Run et VPS)
docker build -t forgebox-studio:local .
docker run --rm -p 8080:8080 \
  -e PORT=8080 \
  -e NODE_ENV=production \
  -e ALLOW_SQLITE_FALLBACK=false \
  -e CONNECTION_SECRET_KEY="$(openssl rand -base64 32)" \
  forgebox-studio:local

curl -fsS http://127.0.0.1:8080/api/health
curl -fsS http://127.0.0.1:8080/health

# Vérification sur Cloud Run
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format='value(status.url)')
curl -fsS "$SERVICE_URL/api/health"
curl -fsS -X POST "$SERVICE_URL/api/connections/test" \
  -H "Content-Type: application/json" \
  -d '{"connectionString":"sqlite:///:memory:"}'
```

---

## 5. Migration future vers un VPS Docker

La même image `Dockerfile` est réutilisable sans modification via `docker-compose.vps.yml`. Voici ce qui change au passage sur VPS :

- **Volume persistant** : PostgreSQL utilise le volume nommé `forgebox_pg_data` (`/var/lib/postgresql/data`) ; un volume optionnel `forgebox_data:/app/.data` est également prêt si vous montez des données locales.
- **Redémarrage automatique** : `restart: unless-stopped` sur tous les services (remplace le *scale-to-zero* de Cloud Run).
- **Reverse proxy / Tunnel HTTPS** : le conteneur écoute sur `127.0.0.1:8080` ; placez devant lui **Caddy** (`reverse_proxy 127.0.0.1:8080`), **Nginx** (+ Let's Encrypt) ou **Cloudflare Tunnel** (sans port entrant public).
- **Profil optionnel `notebooks`** : désactivé par défaut pour économiser la RAM ; activez le runtime FastAPI/Python complet avec :
  ```bash
  docker compose -f docker-compose.vps.yml --profile notebooks up -d --build
  ```
- **Démarrage standard & sauvegardes** :
  ```bash
  cp .env.example .env && chmod 600 .env
  docker compose -f docker-compose.vps.yml up -d --build
  curl -fsS http://127.0.0.1:8080/api/health

  # Sauvegarde PostgreSQL
  docker exec forgebox-vps-postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "backup-$(date +%F).sql.gz"
  ```
