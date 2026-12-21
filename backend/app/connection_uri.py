"""Multi-engine Connection String / DSN / URI parser, validator, redactor, and tester for FastAPI."""

from __future__ import annotations

import importlib.util
import re
import socket
import time
from typing import Any
from urllib.parse import parse_qsl, unquote

SCHEME_RULES: dict[str, dict[str, Any]] = {
    "postgresql": {"driverId": "postgresql:postgres-jdbc", "connectorId": "postgresql", "engineLabel": "PostgreSQL", "defaultPort": "5432", "defaultDb": "postgres", "defaultTls": True, "isNoSql": False},
    "postgres": {"driverId": "postgresql:postgres-jdbc", "connectorId": "postgresql", "engineLabel": "PostgreSQL", "defaultPort": "5432", "defaultDb": "postgres", "defaultTls": True, "isNoSql": False},
    "mysql": {"driverId": "mysql:mysql8", "connectorId": "mysql", "engineLabel": "MySQL", "defaultPort": "3306", "defaultDb": "mysql", "defaultTls": True, "isNoSql": False},
    "mysql2": {"driverId": "mysql:mysql8", "connectorId": "mysql", "engineLabel": "MySQL", "defaultPort": "3306", "defaultDb": "mysql", "defaultTls": True, "isNoSql": False},
    "mariadb": {"driverId": "mysql:mariaDB", "connectorId": "mariadb", "engineLabel": "MariaDB", "defaultPort": "3306", "defaultDb": "mariadb", "defaultTls": True, "isNoSql": False},
    "mssql": {"driverId": "sqlserver:microsoft", "connectorId": "sqlserver", "engineLabel": "SQL Server", "defaultPort": "1433", "defaultDb": "master", "defaultTls": True, "isNoSql": False},
    "sqlserver": {"driverId": "sqlserver:microsoft", "connectorId": "sqlserver", "engineLabel": "SQL Server", "defaultPort": "1433", "defaultDb": "master", "defaultTls": True, "isNoSql": False},
    "oracle": {"driverId": "oracle:oracle_thin", "connectorId": "oracle", "engineLabel": "Oracle", "defaultPort": "1521", "defaultDb": "ORCL", "defaultTls": False, "isNoSql": False},
    "sqlite": {"driverId": "sqlite:sqlite_jdbc", "connectorId": "sqlite", "engineLabel": "SQLite", "defaultPort": "", "defaultDb": "local.db", "defaultTls": False, "isNoSql": False, "embedded": True},
    "snowflake": {"driverId": "snowflake:snowflake_jdbc", "connectorId": "snowflake", "engineLabel": "Snowflake", "defaultPort": "443", "defaultDb": "ANALYTICS_DB", "defaultTls": True, "isNoSql": False},
    "bigquery": {"driverId": "platform:bigquery", "connectorId": "bigquery", "engineLabel": "Google BigQuery", "defaultPort": "443", "defaultDb": "analytics_dataset", "defaultTls": True, "isNoSql": False},
    "redshift": {"driverId": "platform:redshift", "connectorId": "redshift", "engineLabel": "Amazon Redshift", "defaultPort": "5439", "defaultDb": "dev", "defaultTls": True, "isNoSql": False},
    "clickhouse": {"driverId": "clickhouse:clickhouse_jdbc", "connectorId": "clickhouse", "engineLabel": "ClickHouse", "defaultPort": "8123", "defaultDb": "default", "defaultTls": False, "isNoSql": False},
    "clickhouses": {"driverId": "clickhouse:clickhouse_jdbc", "connectorId": "clickhouse", "engineLabel": "ClickHouse (TLS)", "defaultPort": "8443", "defaultDb": "default", "defaultTls": True, "isNoSql": False},
    "db2": {"driverId": "ibm:db2_jdbc", "connectorId": "db2", "engineLabel": "IBM Db2", "defaultPort": "50000", "defaultDb": "BLUDB", "defaultTls": True, "isNoSql": False},
    "vertica": {"driverId": "platform:vertica", "connectorId": "vertica", "engineLabel": "Vertica", "defaultPort": "5433", "defaultDb": "VMart", "defaultTls": True, "isNoSql": False},
    "teradata": {"driverId": "platform:teradata", "connectorId": "teradata", "engineLabel": "Teradata", "defaultPort": "1025", "defaultDb": "DBC", "defaultTls": True, "isNoSql": False},
    "duckdb": {"driverId": "duckdb:duckdb_jdbc", "connectorId": "duckdb", "engineLabel": "DuckDB", "defaultPort": "", "defaultDb": ":memory:", "defaultTls": False, "isNoSql": False, "embedded": True},
    "mongodb": {"driverId": "mongodb:mongo_jdbc", "connectorId": "mongodb", "engineLabel": "MongoDB", "defaultPort": "27017", "defaultDb": "admin", "defaultTls": False, "isNoSql": True},
    "mongodb+srv": {"driverId": "mongodb:mongo_jdbc", "connectorId": "mongodb", "engineLabel": "MongoDB Atlas (SRV)", "defaultPort": "27017", "defaultDb": "admin", "defaultTls": True, "isNoSql": True, "isSrv": True},
    "redis": {"driverId": "nosql:redis", "connectorId": "redis", "engineLabel": "Redis", "defaultPort": "6379", "defaultDb": "0", "defaultTls": False, "isNoSql": True},
    "rediss": {"driverId": "nosql:redis", "connectorId": "redis", "engineLabel": "Redis (TLS)", "defaultPort": "6379", "defaultDb": "0", "defaultTls": True, "isNoSql": True},
    "valkey": {"driverId": "nosql:valkey", "connectorId": "redis", "engineLabel": "Valkey", "defaultPort": "6379", "defaultDb": "0", "defaultTls": False, "isNoSql": True},
    "valkeys": {"driverId": "nosql:valkey", "connectorId": "redis", "engineLabel": "Valkey (TLS)", "defaultPort": "6379", "defaultDb": "0", "defaultTls": True, "isNoSql": True},
    "elasticsearch": {"driverId": "nosql:elasticsearch", "connectorId": "elasticsearch", "engineLabel": "Elasticsearch", "defaultPort": "9200", "defaultDb": "", "defaultTls": False, "isNoSql": True},
    "elasticsearchs": {"driverId": "nosql:elasticsearch", "connectorId": "elasticsearch", "engineLabel": "Elasticsearch (TLS)", "defaultPort": "9200", "defaultDb": "", "defaultTls": True, "isNoSql": True},
    "opensearch": {"driverId": "nosql:opensearch", "connectorId": "elasticsearch", "engineLabel": "OpenSearch", "defaultPort": "9200", "defaultDb": "", "defaultTls": False, "isNoSql": True},
    "opensearchs": {"driverId": "nosql:opensearch", "connectorId": "elasticsearch", "engineLabel": "OpenSearch (TLS)", "defaultPort": "9200", "defaultDb": "", "defaultTls": True, "isNoSql": True},
    "cassandra": {"driverId": "nosql:cassandra", "connectorId": "cassandra", "engineLabel": "Apache Cassandra", "defaultPort": "9042", "defaultDb": "system", "defaultTls": False, "isNoSql": True},
    "scylladb": {"driverId": "nosql:scylladb", "connectorId": "cassandra", "engineLabel": "ScyllaDB", "defaultPort": "9042", "defaultDb": "system", "defaultTls": False, "isNoSql": True},
    "couchbase": {"driverId": "nosql:couchbase", "connectorId": "couchbase", "engineLabel": "Couchbase", "defaultPort": "8093", "defaultDb": "default", "defaultTls": False, "isNoSql": True},
    "couchbases": {"driverId": "nosql:couchbase", "connectorId": "couchbase", "engineLabel": "Couchbase (TLS)", "defaultPort": "18093", "defaultDb": "default", "defaultTls": True, "isNoSql": True},
    "dynamodb": {"driverId": "cloud:aws_dynamodb", "connectorId": "dynamodb", "engineLabel": "Amazon DynamoDB", "defaultPort": "443", "defaultDb": "us-east-1", "defaultTls": True, "isNoSql": True},
    "neo4j": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": False, "isNoSql": True},
    "neo4j+s": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j (TLS)", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": True, "isNoSql": True},
    "neo4j+ssc": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j (TLS Self-Signed)", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": True, "isNoSql": True},
    "bolt": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j (Bolt)", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": False, "isNoSql": True},
    "bolt+s": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j (Bolt TLS)", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": True, "isNoSql": True},
    "bolt+ssc": {"driverId": "nosql:neo4j", "connectorId": "neo4j", "engineLabel": "Neo4j (Bolt TLS Self-Signed)", "defaultPort": "7687", "defaultDb": "neo4j", "defaultTls": True, "isNoSql": True},
    "cosmosdb": {"driverId": "nosql:cosmosdb", "connectorId": "azure_sql", "engineLabel": "Azure Cosmos DB", "defaultPort": "443", "defaultDb": "default", "defaultTls": True, "isNoSql": True},
}

_SENSITIVE_KEYS = {
    "password", "passwd", "pwd", "pass", "secret", "token", "access_token",
    "auth_token", "apikey", "api_key", "accountkey", "sharedaccesskey",
    "aws_secret_access_key", "private_key", "client_secret",
}
_DANGEROUS_KEYS = {
    "allowloadlocalinfile", "uselocalinfile", "enablelocalinfile", "autodeserialize",
    "socketfactory", "queryinterceptors", "statementinterceptors", "sslfactory",
    "authenticationpluginclass", "loggerlevel", "loggerfile", "init", "attach",
    "allow_url_fopen", "loadextension", "sessionvariables", "exec", "command",
    "shell", "class", "javaclass", "truststorepassword",
}
_BLOCKED_METADATA_HOSTS = {
    "169.254.169.254", "169.254.170.2", "metadata.google.internal", "metadata.goog",
    "metadata.azure.com", "metadata.aws.internal", "100.100.100.200", "fd00:ec2::254",
    "0.0.0.0", "[::]",
}
_FORBIDDEN_PATH_RE = re.compile(r"^(/etc/|/proc/|/sys/|/dev/|/root/|C:\\Windows\\)", re.I)


def is_blocked_host(host: str) -> bool:
    cleaned = (host or "").strip().lower().strip("[]")
    if not cleaned:
        return False
    if cleaned in _BLOCKED_METADATA_HOSTS or cleaned.startswith("169.254."):
        return True
    return cleaned.startswith("metadata.") and "internal" in cleaned


def redact_uri(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    text = re.sub(
        r"((?:^|;)\s*(?:pwd|password|pass|secret|token|accountkey|sharedaccesskey)\s*=\s*)([^;]*)",
        r"\1***",
        text,
        flags=re.I,
    )
    if "://" not in text and not text.lower().startswith("jdbc:") and re.match(r"^[^/\s@]+/[^@\s]+@", text):
        text = re.sub(r"^([^/\s@]+)/[^@\s]+@", r"\1:***@", text)
    text = re.sub(
        r"^([a-z][a-z0-9+.:-]*://)([^/?#\s]+)@",
        lambda m: f"{m.group(1)}{m.group(2).split(':', 1)[0]}:***@" if ":" in m.group(2) else m.group(0),
        text,
        flags=re.I,
    )
    text = re.sub(r"^(jdbc:oracle:thin:)([^/@\s]+)/([^@\s]+)@", r"\1\2/***@", text, flags=re.I)
    text = re.sub(
        r"([?&;](?:password|passwd|pwd|pass|secret|token|access_token|auth_token|apikey|api_key|accountkey|sharedaccesskey|client_secret|aws_secret_access_key)=)([^&;#]*)",
        r"\1***",
        text,
        flags=re.I,
    )
    return text


def _split_host_port(hp: str, default_port: str) -> tuple[str, str]:
    hp = hp.strip()
    if not hp:
        return "", default_port
    if hp.startswith("["):
        idx = hp.find("]")
        if idx > 0:
            host = hp[: idx + 1]
            rest = hp[idx + 1 :]
            return host, (rest[1:] if rest.startswith(":") else default_port)
    if ":" in hp:
        left, right = hp.rsplit(":", 1)
        if right.isdigit():
            return left, right
    return hp, default_port


def _validate_port(port: str) -> str | None:
    if not port:
        return None
    if not port.isdigit() or not (1 <= int(port) <= 65535):
        return f'Invalid port "{port}". Expected an integer between 1 and 65535.'
    return None


def _sanitize_options(raw_opts: dict[str, str], warnings: list[str]) -> tuple[bool, str | None, dict[str, str]]:
    safe: dict[str, str] = {}
    for k, v in raw_opts.items():
        kl = k.strip().lower()
        if not kl:
            continue
        if kl in _DANGEROUS_KEYS:
            return False, f'Dangerous connection parameter "{k}" is forbidden for security reasons.', {}
        if any(c in str(v) for c in ("\r", "\n", "\0")):
            return False, f'Invalid control characters detected in parameter "{k}".', {}
        if kl in _SENSITIVE_KEYS:
            safe[k] = "***"
            warnings.append(f'Sensitive parameter "{k}" masked.')
        else:
            safe[k] = str(v)
    return True, None, safe


def _infer_ssl(default_tls: bool, raw_opts: dict[str, str]) -> tuple[str, bool]:
    low = {k.lower(): str(v).lower() for k, v in raw_opts.items()}
    sslmode = low.get("sslmode") or low.get("ssl-mode")
    if sslmode:
        if sslmode in {"disable", "false", "off"}:
            return "disable", False
        if sslmode in {"verify-full", "verify_identity"}:
            return "verify-full", True
        if sslmode in {"verify-ca", "verify_ca"}:
            return "verify-ca", True
        return "require", True
    for key in ("tls", "ssl", "usessl", "encrypt", "sslconnection"):
        if key in low:
            val = low[key]
            if val in {"true", "1", "yes", "required", "strict"}:
                return "require", True
            if val in {"false", "0", "no", "disable", "off"}:
                return "disable", False
    return ("require" if default_tls else "disable"), default_tls


def _parse_semicolon_pairs(segment: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for part in segment.split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        k, v = part.split("=", 1)
        if k.strip():
            out[k.strip()] = v.strip()
    return out


def parse_connection_uri(raw_input: str, *, include_secret: bool = False) -> dict[str, Any]:
    """Parse, validate, and redact a multi-engine DSN/URI. Secrets omitted unless include_secret=True."""
    raw = (raw_input or "").strip()
    warnings: list[str] = []
    if not raw:
        return {"ok": False, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": "", "warnings": [], "error": "Connection string is empty."}
    if any(c in raw for c in ("\r", "\n", "\0")):
        return {"ok": False, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": [], "error": "Connection string contains invalid control characters."}

    # 1. ODBC
    if re.match(r"^(driver|server|dsn)\s*=", raw, re.I) and ";" in raw:
        pairs = _parse_semicolon_pairs(raw)
        low = {k.lower(): v for k, v in pairs.items()}
        ok, err, safe = _sanitize_options(pairs, warnings)
        if not ok:
            return {"ok": False, "hasPassword": bool(low.get("pwd") or low.get("password")), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": err}
        drv = low.get("driver", "").lower()
        rule = SCHEME_RULES["sqlserver"]
        scheme = "odbc+sqlserver"
        for kw, sc in (("postgres", "postgresql"), ("mysql", "mysql"), ("mariadb", "mariadb"), ("oracle", "oracle"), ("db2", "db2"), ("snowflake", "snowflake")):
            if kw in drv:
                rule = SCHEME_RULES[sc]
                scheme = f"odbc+{sc}"
                break
        server = (low.get("server") or low.get("data source") or low.get("address") or "").strip()
        server = re.sub(r"^tcp:", "", server, flags=re.I)
        port = rule["defaultPort"]
        instance = None
        if "," in server:
            server, port = server.split(",", 1)
            port = port.strip() or rule["defaultPort"]
        if "\\" in server:
            server, instance = server.split("\\", 1)
        host = server.strip()
        if not host or is_blocked_host(host):
            return {"ok": False, "hasPassword": bool(low.get("pwd") or low.get("password")), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Blocked or missing host "{host}".'}
        pe = _validate_port(port)
        if pe:
            return {"ok": False, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": pe}
        ssl_mode, tls = _infer_ssl(rule["defaultTls"], pairs)
        pwd = low.get("pwd") or low.get("password") or ""
        res: dict[str, Any] = {
            "ok": True, "driverId": rule["driverId"], "connectorId": rule["connectorId"],
            "engineLabel": rule["engineLabel"], "scheme": scheme, "format": "odbc",
            "isNoSql": rule["isNoSql"], "host": host, "hosts": [host], "port": port,
            "databaseName": low.get("database") or low.get("initial catalog") or rule["defaultDb"],
            "instanceName": instance, "user": low.get("uid") or low.get("user") or low.get("username") or None,
            "hasPassword": bool(pwd), "sslMode": ssl_mode, "tlsEnabled": tls,
            "options": safe, "maskedUri": redact_uri(raw), "warnings": warnings,
        }
        if include_secret and pwd:
            res["password"] = pwd
        return res

    # 2. Oracle JDBC / EZCONNECT
    is_oracle_jdbc = bool(re.match(r"^jdbc:oracle:thin:", raw, re.I))
    is_sqlserver_jdbc = bool(re.match(r"^jdbc:sqlserver://", raw, re.I))
    is_sqlite_jdbc = bool(re.match(r"^jdbc:sqlite:", raw, re.I))

    if is_oracle_jdbc or ("://" not in raw and not raw.lower().startswith("jdbc:") and re.match(r"^(?:[^/\s@]+/[^@\s]+@)?[a-zA-Z0-9.-]+(?::\d{2,5})?/[a-zA-Z0-9_.-]+(?:\?.*)?$", raw)):
        body = re.sub(r"^jdbc:oracle:thin:", "", raw, flags=re.I)
        user, pwd = "", ""
        if "@" in body:
            cred, body = body.split("@", 1)
            if "/" in cred:
                user, pwd = cred.split("/", 1)
            else:
                user = cred
        body = body.lstrip("/")
        raw_opts: dict[str, str] = {}
        if "?" in body:
            body, q = body.split("?", 1)
            raw_opts = dict(parse_qsl(q, keep_blank_values=True))
        ok, err, safe = _sanitize_options(raw_opts, warnings)
        if not ok:
            return {"ok": False, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": err}
        service = "ORCL"
        if "/" in body:
            hp, service = body.split("/", 1)
            host, port = _split_host_port(hp, "1521")
        elif body.count(":") == 2:
            host, port, service = body.split(":", 2)
        else:
            host, port = _split_host_port(body, "1521")
        if not host or is_blocked_host(host):
            return {"ok": False, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Blocked or missing Oracle host "{host}".'}
        pe = _validate_port(port)
        if pe:
            return {"ok": False, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": pe}
        ssl_mode, tls = _infer_ssl(False, raw_opts)
        res = {
            "ok": True, "driverId": "oracle:oracle_thin", "connectorId": "oracle",
            "engineLabel": "Oracle", "scheme": "jdbc:oracle:thin" if is_oracle_jdbc else "oracle",
            "format": "jdbc" if is_oracle_jdbc else "ezconnect", "isNoSql": False,
            "host": host, "hosts": [host], "port": port, "databaseName": service or "ORCL",
            "serviceName": service or "ORCL", "user": user or None, "hasPassword": bool(pwd),
            "sslMode": ssl_mode, "tlsEnabled": tls, "options": safe,
            "maskedUri": redact_uri(raw), "warnings": warnings,
        }
        if include_secret and pwd:
            res["password"] = pwd
        return res

    if is_sqlserver_jdbc:
        body = re.sub(r"^jdbc:sqlserver://", "", raw, flags=re.I)
        hp_part, param_part = (body.split(";", 1) + [""])[:2]
        pairs = _parse_semicolon_pairs(param_part)
        low = {k.lower(): v for k, v in pairs.items()}
        ok, err, safe = _sanitize_options(pairs, warnings)
        if not ok:
            return {"ok": False, "hasPassword": bool(low.get("password")), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": err}
        instance = None
        if "\\" in hp_part:
            hp_part, instance = hp_part.split("\\", 1)
        host, port = _split_host_port(hp_part, "1433")
        if not host or is_blocked_host(host):
            return {"ok": False, "hasPassword": bool(low.get("password")), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Blocked or missing SQL Server host "{host}".'}
        pe = _validate_port(port)
        if pe:
            return {"ok": False, "hasPassword": bool(low.get("password")), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": pe}
        ssl_mode, tls = _infer_ssl(True, pairs)
        pwd = low.get("password") or ""
        res = {
            "ok": True, "driverId": "sqlserver:microsoft", "connectorId": "sqlserver",
            "engineLabel": "SQL Server", "scheme": "jdbc:sqlserver", "format": "jdbc",
            "isNoSql": False, "host": host, "hosts": [host], "port": port,
            "databaseName": low.get("databasename") or low.get("database") or "master",
            "instanceName": instance, "user": low.get("user") or low.get("username") or None,
            "hasPassword": bool(pwd), "sslMode": ssl_mode, "tlsEnabled": tls,
            "options": safe, "maskedUri": redact_uri(raw), "warnings": warnings,
        }
        if include_secret and pwd:
            res["password"] = pwd
        return res

    if is_sqlite_jdbc:
        fpath = re.sub(r"^jdbc:sqlite:", "", raw, flags=re.I).strip() or "local.db"
        if ".." in fpath or _FORBIDDEN_PATH_RE.match(fpath):
            return {"ok": False, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": "SQLite path traversal or system directory access is prohibited."}
        return {"ok": True, "driverId": "sqlite:sqlite_jdbc", "connectorId": "sqlite", "engineLabel": "SQLite", "scheme": "jdbc:sqlite", "format": "jdbc", "isNoSql": False, "host": "localhost", "hosts": ["localhost"], "port": "", "databaseName": fpath, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings}

    # 3. Standard scheme://...
    is_jdbc = raw.lower().startswith("jdbc:")
    normalized = raw[5:] if is_jdbc else raw
    m = re.match(r"^([a-z][a-z0-9+.-]*)://(.*)$", normalized, re.I)
    if not m:
        return {"ok": False, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": "Unsupported or malformed connection string format."}

    full_scheme = m.group(1).lower()
    base_scheme = full_scheme.split("+", 1)[0]
    rule = SCHEME_RULES.get(full_scheme) or SCHEME_RULES.get(base_scheme)
    if not rule:
        return {"ok": False, "scheme": full_scheme, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Unsupported URI scheme "{full_scheme}://".'}

    rest = m.group(2).split("#", 1)[0]
    query_str = ""
    if "?" in rest:
        rest, query_str = rest.split("?", 1)
    raw_opts = dict(parse_qsl(query_str, keep_blank_values=True)) if query_str else {}
    ok, err, safe = _sanitize_options(raw_opts, warnings)
    if not ok:
        return {"ok": False, "scheme": full_scheme, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": err}

    if rule.get("embedded"):
        db_name = rest.lstrip("/") or rule["defaultDb"]
        if db_name != ":memory:" and (".." in db_name or _FORBIDDEN_PATH_RE.match(db_name)):
            return {"ok": False, "scheme": full_scheme, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'{rule["engineLabel"]} path traversal or system directory access is prohibited.'}
        return {"ok": True, "driverId": rule["driverId"], "connectorId": rule["connectorId"], "engineLabel": rule["engineLabel"], "scheme": f"jdbc:{full_scheme}" if is_jdbc else full_scheme, "format": "jdbc" if is_jdbc else "uri", "isNoSql": False, "host": "localhost", "hosts": ["localhost"], "port": "", "databaseName": db_name, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": safe, "maskedUri": redact_uri(raw), "warnings": warnings}

    authority, path_raw = (rest.split("/", 1) + [""])[:2]
    path_raw = unquote(path_raw)
    if not authority:
        return {"ok": False, "scheme": full_scheme, "hasPassword": False, "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Missing host in "{full_scheme}://" URI.'}

    user, pwd = "", ""
    host_list_str = authority
    if "@" in authority:
        userinfo, host_list_str = authority.rsplit("@", 1)
        if ":" in userinfo:
            u, p = userinfo.split(":", 1)
            user, pwd = unquote(u), unquote(p)
        else:
            user = unquote(userinfo)

    entries = [e.strip() for e in host_list_str.split(",") if e.strip()]
    if not entries:
        return {"ok": False, "scheme": full_scheme, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": "Missing hostname in URI."}

    primary_host, primary_port = _split_host_port(entries[0], "" if rule.get("isSrv") else rule["defaultPort"])
    hosts: list[str] = []
    for entry in entries:
        h, p = _split_host_port(entry, "" if rule.get("isSrv") else rule["defaultPort"])
        if not h or is_blocked_host(h) or any(ch.isspace() for ch in h):
            return {"ok": False, "scheme": full_scheme, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": f'Blocked or invalid host "{h}".'}
        pe = _validate_port(p)
        if pe:
            return {"ok": False, "scheme": full_scheme, "hasPassword": bool(pwd), "sslMode": "disable", "tlsEnabled": False, "options": {}, "maskedUri": redact_uri(raw), "warnings": warnings, "error": pe}
        hosts.append(h)

    ssl_mode, tls = _infer_ssl(bool(rule["defaultTls"]), raw_opts)
    db_name = path_raw or raw_opts.get("database") or raw_opts.get("db") or raw_opts.get("keyspace") or raw_opts.get("bucket") or rule["defaultDb"]
    service_name = None
    instance_name = None
    if base_scheme == "oracle":
        service_name = path_raw or raw_opts.get("service_name") or raw_opts.get("serviceName") or "ORCL"
        db_name = service_name
    elif base_scheme == "bigquery":
        db_name = f"{primary_host}/{path_raw}" if path_raw else primary_host
    elif base_scheme == "snowflake":
        instance_name = raw_opts.get("warehouse")
        if "/" in path_raw:
            db_name = path_raw.split("/", 1)[0]

    res = {
        "ok": True,
        "driverId": rule["driverId"],
        "connectorId": rule["connectorId"],
        "engineLabel": rule["engineLabel"],
        "scheme": f"jdbc:{full_scheme}" if is_jdbc else full_scheme,
        "format": "jdbc" if is_jdbc else "uri",
        "isSrv": bool(rule.get("isSrv")),
        "isNoSql": bool(rule["isNoSql"]),
        "host": primary_host,
        "hosts": hosts,
        "port": primary_port,
        "databaseName": db_name,
        "serviceName": service_name,
        "instanceName": instance_name,
        "user": user or None,
        "hasPassword": bool(pwd),
        "sslMode": ssl_mode,
        "tlsEnabled": tls,
        "options": safe,
        "maskedUri": redact_uri(raw),
        "warnings": warnings,
    }
    if include_secret and pwd:
        res["password"] = pwd
    return res


def _tcp_probe(host: str, port: int, timeout_s: float = 2.5) -> tuple[bool, int, str]:
    start = time.perf_counter()
    try:
        with socket.create_connection((host, port), timeout=timeout_s):
            ms = max(1, int((time.perf_counter() - start) * 1000))
            return True, ms, f"TCP handshake succeeded ({host}:{port})"
    except Exception as exc:
        ms = max(1, int((time.perf_counter() - start) * 1000))
        return False, ms, f"TCP connection failed ({host}:{port}): {type(exc).__name__}"


_OPTIONAL_PYTHON_DRIVERS: dict[str, tuple[str, str]] = {
    "mongodb:mongo_jdbc": ("pymongo", "pip install pymongo"),
    "nosql:redis": ("redis", "pip install redis"),
    "nosql:valkey": ("redis", "pip install redis"),
    "nosql:neo4j": ("neo4j", "pip install neo4j"),
    "nosql:cassandra": ("cassandra", "pip install cassandra-driver"),
    "nosql:scylladb": ("cassandra", "pip install cassandra-driver"),
    "nosql:elasticsearch": ("elasticsearch", "pip install elasticsearch"),
    "nosql:opensearch": ("opensearchpy", "pip install opensearch-py"),
    "nosql:couchbase": ("couchbase", "pip install couchbase"),
    "cloud:aws_dynamodb": ("boto3", "pip install boto3"),
    "clickhouse:clickhouse_jdbc": ("clickhouse_connect", "pip install clickhouse-connect"),
    "duckdb:duckdb_jdbc": ("duckdb", "pip install duckdb"),
    "snowflake:snowflake_jdbc": ("snowflake.connector", "pip install snowflake-connector-python"),
    "platform:bigquery": ("google.cloud.bigquery", "pip install google-cloud-bigquery"),
    "mysql:mysql8": ("pymysql", "pip install pymysql"),
    "mysql:mariaDB": ("pymysql", "pip install pymysql"),
    "sqlserver:microsoft": ("pyodbc", "pip install pyodbc"),
}


def test_parsed_connection(parsed: dict[str, Any], raw_uri: str | None = None) -> dict[str, Any]:
    """Run an engine-aware connectivity check for RDBMS or NoSQL with explicit missing-driver messages."""
    if not parsed.get("ok"):
        return {
            "ok": False,
            "latencyMs": 1,
            "serverVersion": "",
            "message": parsed.get("error") or "Invalid connection string",
        }

    driver_id = str(parsed.get("driverId") or "")
    engine_label = str(parsed.get("engineLabel") or driver_id)
    host = str(parsed.get("host") or "")
    port_str = str(parsed.get("port") or "")
    db_name = str(parsed.get("databaseName") or "")

    if is_blocked_host(host):
        return {"ok": False, "latencyMs": 1, "serverVersion": "", "message": f'Blocked host "{host}".'}

    # Embedded SQLite / DuckDB
    if driver_id == "sqlite:sqlite_jdbc":
        import sqlite3

        start = time.perf_counter()
        try:
            target = ":memory:" if db_name == ":memory:" else db_name
            conn = sqlite3.connect(target, timeout=2.0)
            ver = conn.execute("SELECT sqlite_version()").fetchone()[0]
            conn.close()
            return {"ok": True, "latencyMs": max(1, int((time.perf_counter() - start) * 1000)), "serverVersion": f"SQLite {ver}", "message": f"SQLite engine verified ({target})."}
        except Exception as exc:
            return {"ok": False, "latencyMs": max(1, int((time.perf_counter() - start) * 1000)), "serverVersion": "SQLite", "message": f"SQLite check failed: {exc}"}

    if driver_id == "duckdb:duckdb_jdbc":
        if importlib.util.find_spec("duckdb") is None:
            return {"ok": False, "latencyMs": 1, "serverVersion": "DuckDB", "message": "Optional Python driver 'duckdb' is not installed on this backend. Run: pip install duckdb"}

    # Redis / Valkey live PING if redis package installed
    if driver_id in {"nosql:redis", "nosql:valkey"} and raw_uri and importlib.util.find_spec("redis") is not None:
        import redis as redis_lib  # type: ignore[import-not-found]

        start = time.perf_counter()
        try:
            r = redis_lib.from_url(raw_uri, socket_connect_timeout=2.5, socket_timeout=2.5)
            pong = r.ping()
            info = r.info("server") if pong else {}
            r.close()
            return {
                "ok": bool(pong),
                "latencyMs": max(1, int((time.perf_counter() - start) * 1000)),
                "serverVersion": f"{engine_label} {info.get('redis_version', '')}".strip(),
                "message": f"{engine_label} PING succeeded ({host}:{port_str}).",
            }
        except Exception as exc:
            return {
                "ok": False,
                "latencyMs": max(1, int((time.perf_counter() - start) * 1000)),
                "serverVersion": engine_label,
                "message": f"{engine_label} PING failed: {type(exc).__name__}",
            }

    # PostgreSQL live SELECT 1 via psycopg/sqlalchemy if raw URI provided
    if driver_id in {"postgresql:postgres-jdbc", "platform:redshift"} and raw_uri and importlib.util.find_spec("psycopg") is not None:
        import psycopg  # type: ignore[import-not-found]

        start = time.perf_counter()
        try:
            norm = re.sub(r"^jdbc:", "", raw_uri, flags=re.I)
            norm = re.sub(r"^postgres://", "postgresql://", norm, flags=re.I)
            norm = re.sub(r"^redshift://", "postgresql://", norm, flags=re.I)
            with psycopg.connect(norm, connect_timeout=3) as pg_conn:
                ver = pg_conn.execute("SELECT version()").fetchone()[0]
            return {
                "ok": True,
                "latencyMs": max(1, int((time.perf_counter() - start) * 1000)),
                "serverVersion": str(ver).split(",")[0],
                "message": f"{engine_label} connection verified ({db_name}).",
            }
        except Exception as exc:
            return {
                "ok": False,
                "latencyMs": max(1, int((time.perf_counter() - start) * 1000)),
                "serverVersion": engine_label,
                "message": f"{engine_label} connection failed: {type(exc).__name__}",
            }

    # Optional driver SDK warning + TCP reachability probe
    opt_info = _OPTIONAL_PYTHON_DRIVERS.get(driver_id)
    if opt_info is not None:
        mod_name, install_cmd = opt_info
        has_mod = importlib.util.find_spec(mod_name.split(".")[0]) is not None
        if not has_mod:
            if parsed.get("isSrv") or not port_str:
                return {
                    "ok": False,
                    "latencyMs": 1,
                    "serverVersion": engine_label,
                    "message": f"Optional driver '{mod_name}' is not installed on this server ({install_cmd}). Parsed URI is valid.",
                }
            ok, ms, tcp_msg = _tcp_probe(host, int(port_str))
            return {
                "ok": ok,
                "latencyMs": ms,
                "serverVersion": engine_label,
                "message": f"{tcp_msg}. Note: install optional SDK for native protocol queries ({install_cmd}).",
            }

    # Fallback TCP check for reachable host:port
    if port_str and port_str.isdigit() and not parsed.get("isSrv"):
        ok, ms, tcp_msg = _tcp_probe(host, int(port_str))
        return {"ok": ok, "latencyMs": ms, "serverVersion": engine_label, "message": tcp_msg}

    return {
        "ok": True,
        "latencyMs": 1,
        "serverVersion": engine_label,
        "message": f"URI syntax validated for {engine_label} ({db_name or host}).",
    }
