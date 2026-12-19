# Déploiement Serverless sur Vercel (Vite/React + FastAPI + PostgreSQL)

## 1. Audit Serverless & Corrections Appliquées

| Point d'audit | Risque sur Vercel Serverless | Solution implémentée |
| :--- | :--- | :--- |
| **Persistance locale** | Aucun disque persistant (un fichier SQLite local ou une `Map` en mémoire est perdu à chaque cold start). | Persistance complète sur **PostgreSQL** distant via `SQLAlchemy 2` + `psycopg[binary]` (`backend/app/models.py`). |
| **Connection Pooling** | Les pools persistants épuisent les connexions PostgreSQL lors de la montée en charge multi-lambdas. | Détection automatique (`VERCEL=1` / `VERCEL_ENV` / `SERVERLESS=true`) activant `NullPool` dans `backend/app/database.py` (et `QueuePool` hors serverless). |
| **Démarrage / Cold Start** | Exécuter des migrations bloquantes au chargement du module peut dépasser le délai de démarrage. | Initialisation paresseuse non bloquante (`ensure_schema()`) protégée par verrou lors de la première requête DB. |
| **Timeouts & Tâches longues** | Les fonctions serverless expirent après 10–60s et coupent les timers `setInterval` / WebSockets. | Aucun WebSocket côté app, aucun worker `setInterval` dans FastAPI, et `SET LOCAL statement_timeout = 15000` sur les requêtes SQL. |
| **URLs d'API Frontend** | Des URLs codées en dur cassent les aperçus (*Preview Deployments*). | Appels relatifs `/api/...` routés par `vercel.json` + surcharge optionnelle via `VITE_API_URL`. |

---

## 2. Configuration PostgreSQL (`backend/app/database.py`)

- Variable attendue : `DATABASE_URL` (avec repli automatique sur `POSTGRES_URL` pour les intégrations Neon/Supabase/Vercel).
- Normalisation automatique de `postgres://` et `postgresql://` vers `postgresql+psycopg://`.
- Connexion sécurisée avec `connect_timeout=5` et `sslmode=require` recommandé dans la chaîne de connexion distante (ex. Neon ou Supabase pooler PgBouncer).

---

## 3. Configuration `vercel.json` (Preset Services)

Le fichier racine `vercel.json` orchestre deux services dans un seul déploiement :
- `app` (`root: "."`, `framework: "vite"`) sert le frontend React compilé sur `/(.*)`.
- `backend` (`root: "backend"`, `framework: "fastapi"`) expose l'application `app/main.py` sur `/api/(.*)`.

---

## 4. Étapes de mise en production sur Vercel

1. **Provisionner PostgreSQL** (Neon, Supabase, Railway ou Vercel Marketplace Postgres) et copier l'URL poolée avec SSL (`postgresql://user:pass@host/db?sslmode=require`).
2. **Configurer les variables d'environnement dans Vercel** (*Project Settings → Environment Variables*) :
   - `DATABASE_URL` : URL PostgreSQL distante
   - `APP_ENV` : `production`
   - `GEMINI_API_KEY` : clé API (optionnelle, uniquement pour l'assistant IA serveur)
   - `CORS_ORIGINS` : domaine de production (ex. `https://forgebox.vercel.app`)
3. **Déployer** : pousser sur la branche principale Git ou exécuter `vercel --prod`.
4. **Vérifier** : appeler `GET /api/health` et confirmer `"postgres": "connected"` et `"serverless": true`.
