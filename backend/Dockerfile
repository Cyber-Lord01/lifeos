FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Create a dedicated non-root runtime user
RUN addgroup --system lifeos && adduser --system --ingroup lifeos lifeos

# Install pinned backend dependencies first for layer caching
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy application source (secrets/venv/local DBs excluded by .dockerignore)
COPY alembic.ini ./alembic.ini
COPY main.py ./main.py
COPY alembic ./alembic
COPY app ./app
COPY scripts ./scripts

RUN chown -R lifeos:lifeos /app

USER lifeos

EXPOSE 8000

# Process-level liveness check using stdlib only (independent of external AI/DB availability).
# Uses the first configured TRUSTED_HOSTS hostname when present so strict Host validation passes.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; hosts=[h.strip() for h in (os.getenv('TRUSTED_HOSTS') or '').split(',') if h.strip() and h.strip()!='*']; host=(hosts[0].replace('*.', 'health.', 1) if hosts else 'localhost'); req=urllib.request.Request('http://127.0.0.1:8000/health', headers={'Host': host}); urllib.request.urlopen(req, timeout=3)"]

# Workers never execute database migrations independently on startup.
# Run `python scripts/migrate.py` as a controlled release step before starting workers.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
