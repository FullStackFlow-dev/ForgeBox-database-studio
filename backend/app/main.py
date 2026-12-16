"""ForgeBox Enterprise Platform - FastAPI Control Plane Service."""

import os
from datetime import datetime, timezone
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:3000,https://api-demo.forgebox.io")
allowed_origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

app = FastAPI(
    title=os.getenv("APP_NAME", "ForgeBox Enterprise Platform"),
    version="26.3.0",
    description="Unified Data & Database Engineering Control Plane API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def root_health_check() -> dict[str, str]:
    return {
        "status": "healthy",
        "service": "forgebox-enterprise-api",
        "environment": os.getenv("APP_ENV", "production"),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/v1/health")
def api_v1_health_check() -> dict[str, str]:
    return root_health_check()


@app.get("/api/v1/capabilities")
def platform_capabilities() -> dict[str, list[str]]:
    return {
        "databases": [
            "PostgreSQL",
            "Oracle",
            "SQL Server",
            "MySQL",
            "MariaDB",
            "SQLite",
            "Snowflake",
            "MongoDB",
        ],
        "clouds": ["AWS", "Azure", "GCP", "OCI"],
        "enterprise": ["RBAC", "AuditLogs", "Observability", "AICopilot", "ETLStudio"],
    }
