# Déploiement ForgeBox Database Studio — Google Cloud Run (Free Tier) & Migration VPS

Ce guide décrit le déploiement d'un **service unique portable** sur **Google Cloud Run** dans les limites du *Free Tier*, sans `jupyter-gateway` actif par défaut ni base managée payante obligatoire, puis son transfert direct vers un VPS via **Docker Compose**.

---

## 1. Modes de stockage (`storage_mode`)

| Contexte | Variable | `storage_mode` exposé par `/api/health` | Comportement |
| --- | --- | --- | --- |
| Production / Cloud Run / VPS | `DATABASE_URL` ou `POSTGRES_URL` définie | `persistent` | Persistance PostgreSQL durable (secrets chiffrés au repos). |
| Développement local uniquement | Sans URL Postgres + `NODE_ENV=development` (ou `APP_ENV=dev` / `ALLOW_SQLITE_FALLBACK=true` hors prod/Vercel) | `sqlite_local` | Initialise `.data/forgebox-dev.sqlite` (ignoré par Git) via les migrations portables. Badge discret **« SQLite local (dev) »**. |
| Cloud Run / Vercel / Prod sans DB | Sans URL Postgres + `NODE_ENV=production` ou `VERCEL=1` | `ephemeral` | Refuse tout fallback SQLite silencieux. Avertissement non-bloquant au chargement ; `POST /api/connections/test` reste fonctionnel. |

> **Portabilité des migrations :** toutes les migrations de métadonnées internes (connexions, scripts, notebooks, historique, audit) sont versionnées dans `backend/migrations/*.sql` sans syntaxe propriétaire (`SERIAL`, `JSONB`, `ILIKE`, `NOW()`, `::json`). Elles sont appliquées et vérifiées par somme de contrôle via `fb_schema_migrations` sur **SQLite** (dev) et **PostgreSQL** (prod). Les requêtes utilisateur dans *Espace SQL* / *Notebooks* restent fidèles au dialecte de la base cible.

---

## 2. Préparation des secrets (Secret Manager — zéro secret dans le Dockerfile)

```bash
export PROJECT_ID="votre-projet-gcp"
export REGION="europe-west1"
export SERVICE_NAME="forgebox-studio"

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com artifactregistry.googleapis.com

# Clé de chiffrement des identifiants/URI au repos (générez 32 octets aléatoires)
openssl rand -base64 32 | gcloud secrets create forgebox-connection-key --data-file=-

# Optionnel : URL PostgreSQL externe (ex. Neon, Supabase ou serveur VPS)
# printf '%s' 'postgresql://<user>:<password>@<host>:5432/<db>?sslmode=require' | \
#   gcloud secrets create forgebox-database-url --data-file=-
```

---

## 3. Build & déploiement Cloud Run Free Tier

```bash
# Construire et déployer depuis le Dockerfile multi-stage (PORT=8080, 1 service unique)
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
  --set-env-vars "NODE_ENV=production,APP_ENV=production,AUTH_MODE=none,NOTEBOOK_KERNEL_MODE=mock_sql" \
  --set-secrets "CONNECTION_SECRET_KEY=forgebox-connection-key:latest"
```

> Pour activer le mode `persistent` avec une base PostgreSQL existante : ajoutez `DATABASE_URL=forgebox-database-url:latest` à `--set-secrets`. Pour augmenter la marge RAM si nécessaire, passez `--memory 1Gi`.

### Vérification après déploiement

```bash
SERVICE_URL=$(gcloud run services describe "$SERVICE_NAME" --region "$REGION" --format='value(status.url)')

# Vérifier l'état de stockage (persistent ou ephemeral)
curl -sS "$SERVICE_URL/api/health"

# Tester une connexion ponctuelle (fonctionne même en mode ephemeral)
curl -sS -X POST "$SERVICE_URL/api/connections/test" \
  -H "Content-Type: application/json" \
  -d '{"connectionString":"sqlite:///:memory:"}'
```

---

## 4. Checklist de migration vers un VPS Docker Compose

La même image `Dockerfile` fonctionne sans modification sur VPS :

1. **Cloner le dépôt** sur le VPS et créer `.env` (permissions `chmod 600 .env`) depuis `.env.example` :
   - Renseigner `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `CONNECTION_SECRET_KEY` et `CORS_ORIGINS`.
   - Optionnel : configurer `AUTH_MODE=local` ou `oidc`.
2. **Démarrer la stack avec volume persistant** (`restart: unless-stopped`) :
   ```bash
   docker compose -f docker-compose.vps.yml up -d --build
   ```
3. **Vérifier la santé et les migrations** :
   ```bash
   curl -sS http://127.0.0.1:8080/api/health
   docker compose -f docker-compose.vps.yml logs -f app
   ```
4. **Exposer en HTTPS via reverse proxy ou tunnel** :
   - **Caddy** : `forgebox.votre-domaine.tld { reverse_proxy 127.0.0.1:8080 }`
   - **Nginx** : `proxy_pass http://127.0.0.1:8080;` avec certificat Let's Encrypt
   - **Cloudflare Tunnel** : pointer vers `http://127.0.0.1:8080` (aucun port entrant public requis)
5. **Sauvegardes régulières PostgreSQL** :
   ```bash
   docker exec forgebox-vps-postgres pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip > "backup-$(date +%F).sql.gz"
   ```
6. **Validation CI des migrations avant déploiement** : exécuter `npm run test` (SQLite) et rejouer `backend/migrations/*.sql` sur une base PostgreSQL de pré-production avant chaque mise en ligne.
