---
name: lifeos-dev-stack
description: >-
  Start and verify the full LifeOS development stack in sequence: FastAPI backend
  (port 8000), Cloudflare Quick Tunnel if not running, and Expo Metro/Web server
  (port 8081) wired to the active tunnel URL. Use whenever the user asks to
  activate, start, or restart the LifeOS backend or dev stack.
---

# LifeOS Full Stack Activation Runbook

Always bring up and verify the three services in order so Expo receives the live
Cloudflare HTTPS endpoint.

## Step 1: Activate FastAPI Backend (Port `8000`)

1. Check whether port `8000` is already listening (`ss -tlnp | grep 8000`).
2. If not running, ensure migrations are current and start Uvicorn in daemon mode (`IsDaemon: true`) from `backend/`:
   ```bash
   cd /home/cyber_lord/LifeOS/backend && PYTHONPATH=venv/lib/python3.14/site-packages:. ./venv/bin/alembic upgrade head && PYTHONPATH=venv/lib/python3.14/site-packages:. venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000
   ```
3. Verify local health and DB integrity:
   - `curl -sS http://127.0.0.1:8000/health` returns `200 OK` (`{"status":"online",...}`).
   - `sqlite3 /home/cyber_lord/LifeOS/backend/lifeos.db "PRAGMA integrity_check;"` returns `ok`.

## Step 2: Ensure Cloudflare Tunnel Is Active (`cloudflared`)

1. Check whether `cloudflared` is both running AND healthy:
   - `curl -sf http://127.0.0.1:20241/ready` must return HTTP `200` (if it returns `503` / `readyConnections: 0`, the ephemeral tunnel expired on Cloudflare's side and `cloudflared` must be killed and restarted).
   - Also confirm `curl -4 -sf https://<hostname>/health` returns `200 OK`.
2. If it is **off** or unhealthy, terminate any stale `cloudflared` process and start a new Quick Tunnel in daemon mode (`IsDaemon: true`):
   ```bash
   cloudflared tunnel --url http://localhost:8000
   ```
3. Discover the active public hostname (Quick Tunnels assign a new URL on every restart):
   ```bash
   curl -sS http://127.0.0.1:20241/quicktunnel
   ```
   (Fallback: inspect the daemon task log for the `https://*.trycloudflare.com` URL.)
4. Verify tunnel health and CORS before starting Expo:
   - `curl -4 -is https://<hostname>/health` → `HTTP/2 200` (if DNS just propagated, allow a brief retry).
   - Confirm `OPTIONS https://<hostname>/api/v1/auth/login` returns CORS headers.

## Step 3: Activate Expo Dev & Web Server (Port `8081`)

1. Check whether port `8081` is already listening (`ss -tlnp | grep 8081`).
   - If Expo is already running with an **expired** `EXPO_PUBLIC_API_URL` from an older tunnel, restart it with the new URL (stop the old task only if its `EXPO_PUBLIC_API_URL` is stale).
2. Start Expo in daemon mode (`IsDaemon: true`) with the active Cloudflare HTTPS URL:
   ```bash
   cd /home/cyber_lord/LifeOS && EXPO_PUBLIC_API_URL=https://<hostname> npx expo start --host lan
   ```
3. Verify readiness once Metro finishes booting:
   - `ss -tlnp | grep 8081` is listening.
   - `http://127.0.0.1:8081` and `http://<lan-ip>:8081` return `HTTP 200`.

## Reporting Checklist

Report the live status, PID/task ID, and verified URLs for all three layers:
- FastAPI (`http://127.0.0.1:8000` and `http://<lan-ip>:8000`)
- Cloudflare Quick Tunnel (`https://<hostname>`)
- Expo Metro (`exp://<lan-ip>:8081`) & Expo Web (`http://localhost:8081`, `http://<lan-ip>:8081`)
