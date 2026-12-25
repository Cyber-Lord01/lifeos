# LifeOS Backend Deployment Guide (Stage 5.2B)

This guide covers reproducible staging and production deployment of the LifeOS FastAPI backend (`backend/`).

---

## 1. Environment Modes

- `development`: local SQLite database (`sqlite:///./lifeos.db`), permissive LAN/localhost CORS regex and trusted hosts, `RATE_LIMIT_ENABLED=false` by default (`memory://` when enabled).
- `staging` / `production`: strict fail-closed validation on startup (`validate_production_config()`):
  - Strong `SECRET_KEY` (`>= 32` chars, non-default).
  - Non-SQLite PostgreSQL `DATABASE_URL` (`postgres://` and `postgresql://` normalize to `postgresql+psycopg://`).
  - Explicit non-wildcard `CORS_ALLOWED_ORIGINS`.
  - Explicit non-wildcard `TRUSTED_HOSTS`.
  - `RATE_LIMIT_ENABLED=true` with shared `RATE_LIMIT_STORAGE_URL=database` (using PostgreSQL `rate_limit_buckets`). `staging` permits `memory://` **only** when `ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT=true` and `WEB_CONCURRENCY=1`; `production` always forbids `memory://`.

---

## 2. Required Environment Variables

Use `backend/.env.example` as reference. Never bake `.env` files or secrets into container images.

| Variable | Local Development Default | Staging / Production Requirement |
|---|---|---|
| `ENVIRONMENT` | `development` | `staging` or `production` |
| `SECRET_KEY` | dev fallback string | Required random secret (`openssl rand -hex 32`) |
| `DATABASE_URL` | `sqlite:///./lifeos.db` | Required PostgreSQL URL (`postgresql+psycopg://...`) |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:8081,...` | Required comma-separated explicit origins (never `*`) |
| `CORS_ALLOW_CREDENTIALS` | `true` | `true` (safe only with explicit origins) |
| `TRUSTED_HOSTS` | `*` (dev convenience) | Required explicit hostnames (e.g. `api-staging.example.com`) |
| `RATE_LIMIT_ENABLED` | `false` | Required `true` |
| `RATE_LIMIT_STORAGE_URL` | `memory://` | Required `database` (`staging` single-worker `memory://` requires opt-in) |
| `RATE_LIMIT_TRUST_PROXY_HEADERS` | `false` | Set `true` behind trusted proxies listed in `TRUSTED_PROXY_IPS` to honor `X-Forwarded-For` for rate limiting |
| `TRUSTED_PROXY_IPS` | empty | CIDR/IP list of trusted reverse proxy peers (governs `X-Forwarded-Proto` HSTS trust even if rate-limit proxy header trust is `false`; e.g. `10.0.0.0/8,127.0.0.1/32`) |
| `AI_ENABLED` | `false` | Optional (`true` if `GROQ_API_KEY` configured) |
| `GROQ_API_KEY` | empty | Required when `AI_ENABLED=true` |

PostgreSQL pool settings (`DB_POOL_PRE_PING=true`, `DB_POOL_SIZE=5`, `DB_MAX_OVERFLOW=10`, `DB_POOL_TIMEOUT=30`, `DB_POOL_RECYCLE=1800`, `DB_CONNECT_TIMEOUT=10`) are configurable via environment variables.

---

## 3. Dependency Installation & Container Build

Dependencies are pinned in `backend/requirements.txt` (including `psycopg[binary]==3.2.6`):

```bash
cd /path/to/LifeOS/backend
python3 -m venv .venv
.venv/bin/pip install --no-cache-dir -r requirements.txt
```

Docker build (from `backend/` context, `.dockerignore` excludes `.env`, `venv/`, and `*.db`):

```bash
docker build -t lifeos-backend ./backend
```

---

## 4. Database Migration Execution

FastAPI workers **do not** run migrations automatically at startup. Execute migrations **once** per release before starting or rolling application workers:

```bash
# Using explicit migration runner (recommended for release hooks):
python scripts/migrate.py

# Or via Alembic directly (uses normalized DATABASE_URL via env.py):
alembic upgrade head
```

`scripts/migrate.py` uses `settings.DATABASE_URL`, never silently skips an uninitialized database, refuses SQLite in `staging`/`production`, and exits non-zero on failure.

---

## 5. Application Startup

Run Uvicorn workers without executing migrations inside workers:

```bash
# Single-worker staging container default:
uvicorn main:app --host 0.0.0.0 --port 8000

# Multi-worker staging/production (requires RATE_LIMIT_STORAGE_URL=database):
uvicorn main:app --host 0.0.0.0 --port 8000 --workers 2
```

---

## 6. Health & Readiness Endpoints

- `GET /health` (**Liveness**): Returns HTTP `200` (`{"status": "online", ...}`) without hitting the database.
- `GET /ready` (**Readiness**): Executes a lightweight `SELECT 1` probe against PostgreSQL, closing the session after probing. Returns `200` (`{"status": "ready", "checks": {"database": "ok"}}`) when healthy, or `503` (`{"status": "not_ready", "checks": {"database": "unavailable"}}`) without exposing DSNs or errors.

---

## 7. Rate Limiting & Proxy Configuration

Protected endpoints:
- `POST /api/v1/auth/register` (`RATE_LIMIT_AUTH_REGISTER`, default `5/minute`)
- `POST /api/v1/auth/login` (`RATE_LIMIT_AUTH_LOGIN`, default `10/minute`)
- `POST /api/v1/auth/token` (`RATE_LIMIT_AUTH_TOKEN`, default `10/minute`)
- `POST /api/v1/auth/refresh` (`RATE_LIMIT_AUTH_REFRESH`, default `30/minute`)
- `POST /api/v1/ai/chat` (`RATE_LIMIT_AI_CHAT`, default `20/minute`, keyed by authenticated user ID)

With `RATE_LIMIT_STORAGE_URL=database`, counters share atomic `INSERT ... ON CONFLICT DO UPDATE` buckets in the `rate_limit_buckets` table in PostgreSQL—requiring no Redis cluster for staging/production while preventing multi-worker bypass. If the shared storage backend fails in `staging`/`production`, requests fail closed with HTTP `503`.

### Ingress TLS & Proxy Header Trust Model (HSTS & Client IP)

- **TLS / HSTS (`X-Forwarded-Proto`):** In `staging`/`production`, LifeOS emits `Strict-Transport-Security: max-age=31536000; includeSubDomains` for direct HTTPS connections or when the direct TCP socket peer belongs to `TRUSTED_PROXY_IPS` (independent of `RATE_LIMIT_TRUST_PROXY_HEADERS`) and `X-Forwarded-Proto` unambiguously resolves to `https`. Reverse-proxy ingress must overwrite/strip client-supplied `X-Forwarded-Proto` at the TLS termination boundary; conflicting multi-hop values (e.g. `"https, http"` or `"http, https"`) fail closed and suppress HSTS.
- **Rate-Limit Client IP (`X-Forwarded-For`):** Honored from right to left only when both `RATE_LIMIT_TRUST_PROXY_HEADERS=true` and the direct TCP peer matches `TRUSTED_PROXY_IPS`.

### Expired Rate-Limit Bucket Cleanup

To prevent unbounded growth of expired rows in `rate_limit_buckets`, schedule the bounded batch cleanup command periodically (for example every 15 minutes via cron, systemd timer, or Kubernetes CronJob):

```bash
cd /path/to/LifeOS/backend
python scripts/cleanup_rate_limits.py --batch-size 1000
```

Each batch deletes up to `--batch-size` expired rows (`window_reset_ms <= now`) in its own short transaction and re-checks the expiry predicate in the `DELETE` filter so concurrent updates to active buckets are never removed. Use `--max-batches <N>` if you want to bound work per cron invocation.

---

## 8. Running PostgreSQL Integration Tests (Optional When Postgres Is Available)

Set `LIFEOS_TEST_POSTGRES_URL` to a dedicated **empty** test PostgreSQL database (never production or `backend/lifeos.db`):

```bash
cd backend
LIFEOS_TEST_POSTGRES_URL="postgresql+psycopg://postgres:postgres@localhost:5432/lifeos_test" \
  ./venv/bin/python -m unittest tests/test_stage52b_deployment_readiness.py -v
```

---

## 9. Staging Docker Compose & Caddy TLS Ingress (Stage 5.3D-2)

For reproducible containerized staging (`postgres` + `migrate` + `backend` + `caddy`):

1. **DNS & Firewall Prerequisites:**
   - Point public `A`/`AAAA` DNS records for `STAGING_DOMAIN` to the staging host.
   - Allow inbound TCP `80` (ACME HTTP-01 challenge + HTTP→HTTPS redirect) and `443` (HTTPS ingress) on Caddy only; keep ports `8000` and `5432` closed on host interfaces.
2. **Staging Environment File & Mandatory Pre-Deployment Variables:**
   - Copy `backend/.env.staging.example` to `backend/.env.staging` (untracked/ignored by Git and Docker builds; never commit real secrets or bake `.env` files into images).
   - Every variable in `backend/.env.staging.example` starting with `CHANGE_ME_*` or `.invalid` is an **example placeholder only** and must be replaced before deployment:
     - `STAGING_DOMAIN`: Staging DNS hostname (`A`/`AAAA` record pointing to host).
     - `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: PostgreSQL credentials shared with the `postgres` service.
     - `SECRET_KEY`: Random 32+ character signing key (`openssl rand -hex 32`).
     - `DATABASE_URL`: PostgreSQL DSN matching `POSTGRES_*` (`postgresql+psycopg://<user>:<password>@postgres:5432/<db>`, or `?sslmode=require` for managed external PostgreSQL).
     - `ENVIRONMENT=staging`, `CORS_ALLOWED_ORIGINS` (explicit HTTPS origins, never `*`), `TRUSTED_HOSTS` (matching `STAGING_DOMAIN`, never `*`), `TRUSTED_PROXY_IPS=172.28.10.10/32`, `RATE_LIMIT_ENABLED=true`, `RATE_LIMIT_STORAGE_URL=database`, and `RATE_LIMIT_TRUST_PROXY_HEADERS=true`.
   - Always pass the single `--env-file` flag to `docker compose` so `postgres`, `migrate`, `backend`, and `caddy` consume identical configuration:
     ```bash
     docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml config --quiet
     ```
3. **Network Topology, Health Checks & Migration Gate:**
   - `database` network (`internal: true`) connects only `postgres`, `migrate`, and `backend`; `caddy` has zero direct database network access.
   - `ingress` network connects `caddy` (`172.28.10.10`) and `backend` (port `8000` internal only, never published to host).
   - `migrate` runs `python scripts/migrate.py` once after `postgres` passes `pg_isready`, blocking `backend` startup unless migrations exit `0`.
   - `caddy` includes a local HTTPS `/health` container check over `127.0.0.1:443` with `--resolve "$STAGING_DOMAIN:443:127.0.0.1"` without exposing Caddy's internal admin endpoint (`:2019`).
4. **Certificate Provisioning & Forwarded Headers:**
   - `deploy/caddy/Caddyfile` automatically provisions/renews ACME TLS certificates when `STAGING_DOMAIN` is a public hostname (or uses internal local certs when `STAGING_DOMAIN=localhost`).
   - `reverse_proxy` overwrites client-supplied `X-Forwarded-Proto` with a single authoritative `X-Forwarded-Proto {scheme}` (`https`) alongside `Host {host}`, matching LifeOS `_is_https_request()` HSTS validation.
5. **Bring-up Command:**

```bash
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml up -d --build
```

---

## 10. Staging Operational Procedures (Backups, Rollback & Scheduled Cleanup)

### Pre-Migration PostgreSQL Backup & Restore Verification

Take a logical backup before deploying releases or schema migrations:

```bash
mkdir -p /var/backups/lifeos && chmod 700 /var/backups/lifeos
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner --no-privileges' \
  > "/var/backups/lifeos/lifeos_staging_$(date -u +%Y%m%dT%H%M%SZ).dump"
chmod 600 /var/backups/lifeos/*.dump
```

- **Storage Guidance:** Store backups outside Docker volumes and outside the Git repository, encrypt off-host copies (e.g., encrypted object storage / snapshot vault), and verify restore procedures periodically on an isolated database before relying on them in incidents.
- **Restore & Verify:** Stop application writers before restoring, recreate or clean the target database, restore via `pg_restore`, then re-verify schema revision and `/ready`:

```bash
# 1. Stop API traffic writers
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml stop caddy backend

# 2. Restore snapshot into target database (replace <BACKUP_FILE>)
cat "<BACKUP_FILE>" | docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --no-privileges'

# 3. Verify Alembic revision & restart services cleanly
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT version_num FROM alembic_version;"'
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml up -d --no-build
```

### Migration Rollback Policy

- **Never automatically downgrade live staging/production databases.** Existing migrations `834bfae02191`, `d8e41b6a9f12`, and `e5a83c9d4b21` enforce guarded downgrade checks and raise `RuntimeError` if newer `ai_action_confirmations` rows exist, preventing silent audit-record loss.
- **Recovery Path:** If a deployment fails after a backward-compatible schema migration, roll back the `backend` application image/tag while keeping the schema forward, or restore the pre-migration `pg_dump` backup alongside the previous application revision. Use additive forward migrations (`alembic revision`) to fix forward schemas cleanly.

### Scheduled Rate-Limit Bucket Cleanup in Compose

Run bounded expired-row cleanup periodically against the running PostgreSQL stack:

```bash
docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml run --rm --no-deps backend \
  python scripts/cleanup_rate_limits.py --batch-size 1000 --max-batches 50
```

Example **systemd timer** (`/etc/systemd/system/lifeos-rate-limit-cleanup.service` + `.timer`) running every 15 minutes:

```ini
# /etc/systemd/system/lifeos-rate-limit-cleanup.service
[Unit]
Description=LifeOS Staging Rate-Limit Bucket Cleanup
After=docker.service

[Service]
Type=oneshot
WorkingDirectory=/opt/lifeos
ExecStart=/usr/bin/docker compose --env-file /opt/lifeos/backend/.env.staging -f /opt/lifeos/docker-compose.staging.yml run --rm --no-deps backend python scripts/cleanup_rate_limits.py --batch-size 1000 --max-batches 50
```

```ini
# /etc/systemd/system/lifeos-rate-limit-cleanup.timer
[Unit]
Description=Run LifeOS rate-limit cleanup every 15 minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=15min
Persistent=true

[Install]
WantedBy=timers.target
```

*(Alternative cron entry: `*/15 * * * * cd /opt/lifeos && /usr/bin/docker compose --env-file ./backend/.env.staging -f docker-compose.staging.yml run --rm --no-deps backend python scripts/cleanup_rate_limits.py --batch-size 1000 --max-batches 50 >> /var/log/lifeos-cleanup.log 2>&1`.)*

---

## 11. Local Staging Verification & External Staging Prerequisites (Stage 5.3D-B)

### Local Isolated Staging Simulation vs. External ACME Staging

- **Local internal TLS (`STAGING_DOMAIN=localhost`):** When running `docker-compose.staging.yml` locally for pre-release verification, Caddy provisions an internal/local certificate for `localhost` instead of calling public Let's Encrypt ACME servers. Do **not** point real external DNS traffic to `STAGING_DOMAIN=localhost`.
- **Host Port Conflict Avoidance (Local Only):** Keep `STAGING_HTTP_PORT=80` and `STAGING_HTTPS_PORT=443` on external staging hosts. During local workstation verification where host port `80` or `443` is already occupied, override `STAGING_HTTP_PORT` / `STAGING_HTTPS_PORT` in your temporary `/tmp` env file (for example `18080` and `18443`), keeping container ports `80`/`443` unchanged:
  ```bash
  docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml up -d --build
  # Clean shutdown (add -v only when tearing down disposable local smoke-test volumes):
  docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml down -v --remove-orphans
  ```
- **Preparing an External Temp Env File:** Never place temporary test `.env` files inside the repository build context. Copy `backend/.env.staging.example` to `/tmp/lifeos_staging.env` (`chmod 600`) and replace `POSTGRES_PASSWORD`, `SECRET_KEY` (`openssl rand -hex 32`), matching `DATABASE_URL`, `STAGING_DOMAIN`, `CORS_ALLOWED_ORIGINS`, and `TRUSTED_HOSTS` before running Compose.

### Live Staging PostgreSQL Integration Verification

To run PostgreSQL integration tests against an isolated empty database inside the staging `postgres` container without altering `lifeos_staging`:

```bash
# Create isolated integration DB
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  psql -U lifeos -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE lifeos_pg_integration OWNER lifeos;"

# Run suite inside backend container (override ENVIRONMENT/TRUSTED_HOSTS for TestClient only)
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml run --rm -T --no-deps \
  -e ENVIRONMENT=development \
  -e TRUSTED_HOSTS="*" \
  -e DATABASE_URL="sqlite:////tmp/unused_test.db" \
  -e LIFEOS_TEST_POSTGRES_URL="postgresql+psycopg://lifeos:${POSTGRES_PASSWORD}@postgres:5432/lifeos_pg_integration" \
  backend python -m unittest tests/test_stage52b_deployment_readiness.py tests/test_security_hardening.py tests/test_auth.py -v

# Drop temporary integration DB afterward
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  psql -U lifeos -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS lifeos_pg_integration;"
```

### Non-Destructive Backup & Isolated Restore Verification

Verify backups against a dedicated temporary database (`lifeos_restore_verify`) rather than overwriting live staging data:

```bash
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  pg_dump -U lifeos -d lifeos_staging --format=custom --file=/tmp/verify.dump
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  pg_restore --list /tmp/verify.dump | head -n 20
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  psql -U lifeos -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE lifeos_restore_verify OWNER lifeos;"
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  pg_restore -U lifeos -d lifeos_restore_verify --no-owner --no-privileges /tmp/verify.dump
# Inspect row counts & alembic_version, then drop temporary restore DB & dump file:
docker compose -p lifeos_local_staging --env-file /tmp/lifeos_staging.env -f docker-compose.staging.yml exec -T postgres \
  sh -c 'psql -U lifeos -d lifeos_restore_verify -c "SELECT version_num FROM alembic_version;" && psql -U lifeos -d postgres -c "DROP DATABASE lifeos_restore_verify;" && rm -f /tmp/verify.dump'
```

### Migration Gate Failure & Recovery Behavior

- If `alembic upgrade head` in the `migrate` one-shot container fails (`exit 1`), Compose aborts startup and leaves `backend` and `caddy` in `created` (unstarted) state—preventing unmigrated code from serving traffic.
- Fix the broken migration cleanly (never bypass `migrate`), then re-run `docker compose ... up -d` so `migrate` completes with exit `0` and brings `backend` and `caddy` to `running:healthy`.

### HTTPS Ingress Smoke Tests (Local Port-Override Example: `18080`/`18443`)

```bash
# HTTP -> HTTPS 308 redirect
curl -fsS -o /dev/null -D - --resolve localhost:18080:127.0.0.1 http://localhost:18080/ready

# HTTPS /ready (expect 200, HSTS, X-Content-Type-Options, X-Frame-Options, Referrer-Policy, X-Request-ID)
curl -fsSk -D - --resolve localhost:18443:127.0.0.1 https://localhost:18443/ready

# Interactive docs disabled in staging (expect 404)
curl -sk -o /dev/null -w "%{http_code}\n" --resolve localhost:18443:127.0.0.1 https://localhost:18443/docs

# Auth endpoints emit Cache-Control: no-store even on 401
curl -sk -D - -o /dev/null --resolve localhost:18443:127.0.0.1 https://localhost:18443/api/v1/auth/me
```

### External Public Staging Prerequisites Checklist

Before promoting `docker-compose.staging.yml` onto a real remote staging server:

1. **Public DNS:** Configure `A` / `AAAA` records for `STAGING_DOMAIN` pointing to the staging server public IP.
2. **Firewall:** Allow inbound TCP `80` (ACME HTTP-01 challenge + HTTP→HTTPS `308`) and TCP `443` (HTTPS); block public access to `5432`, `8000`, and Caddy admin `:2019`.
3. **Production-Like Secrets & Env (`backend/.env.staging`):** Set `STAGING_DOMAIN`, `CADDY_GLOBAL_OPTIONS=email ops@<your-domain>`, `STAGING_HTTP_PORT=80`, `STAGING_HTTPS_PORT=443`, explicit HTTPS `CORS_ALLOWED_ORIGINS`, exact `TRUSTED_HOSTS=${STAGING_DOMAIN}`, `TRUSTED_PROXY_IPS=172.28.10.10/32`, `ENVIRONMENT=staging`, strong random `SECRET_KEY` and `POSTGRES_PASSWORD`, and `RATE_LIMIT_STORAGE_URL=database`.
4. **Operations:** Enable the systemd timer (or cron job) for `scripts/cleanup_rate_limits.py` and configure off-host encrypted storage for `pg_dump` backups.
