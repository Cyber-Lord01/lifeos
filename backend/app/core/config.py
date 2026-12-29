import ipaddress
import json
import os
from pathlib import Path
import re
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlsplit

from dotenv import dotenv_values

# Resolve base backend directory
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_FILE = BACKEND_DIR / "lifeos.db"
DEFAULT_ENV_FILE = BACKEND_DIR / ".env"
_UNSET = object()

# Development-only fallback secret (strictly forbidden in production)
DEV_SECRET_FALLBACK = "lifeos-dev-only-insecure-secret-key-32-bytes-minimum-dev"
PLACEHOLDER_SECRET_MARKERS = (
    "change_me",
    "change-me",
    "changeme",
    "placeholder",
)

VALID_AI_PROVIDERS = ("groq", "openrouter", "gemini")
VALID_GEMINI_TIERS = ("free", "paid")
DEFAULT_MODEL_BY_PROVIDER = {
    "groq": "openai/gpt-oss-20b",
    "openrouter": "anthropic/claude-3.5-sonnet",
    "gemini": "gemini-2.5-flash",
}
STRICT_ENVIRONMENTS = ("staging", "stage", "production", "prod")
PRODUCTION_ENVIRONMENTS = ("production", "prod")
DEFAULT_DEV_CORS_ORIGINS: Tuple[str, ...] = (
    "http://localhost:8081",
    "http://127.0.0.1:8081",
    "http://localhost:19006",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)
DEFAULT_DEV_CORS_ORIGIN_REGEX = (
    r"^https?://(localhost|127\.0\.0\.1|"
    r"10\.\d{1,3}\.\d{1,3}\.\d{1,3}|"
    r"172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|"
    r"192\.168\.\d{1,3}\.\d{1,3})(:\d+)?$"
    r"|^https://([A-Za-z0-9-]+\.)+(trycloudflare\.com|ngrok-free\.app|ngrok\.io|"
    r"googleusercontent\.com|cloudworkstations\.dev|antigravity\.google|"
    r"web\.app|firebaseapp\.com)(:\d+)?$"
)
_HOST_PATTERN = re.compile(r"^(\*\.)?[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9\-]*[A-Za-z0-9])?)*$")


def normalize_database_url(raw_url: str) -> str:
    """Normalize PostgreSQL URLs to use psycopg v3 explicitly with SQLAlchemy."""
    cleaned = raw_url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+psycopg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+psycopg://" + cleaned[len("postgresql://") :]
    return cleaned


def _parse_list_env(raw: Optional[str]) -> List[str]:
    if raw is None:
        return []
    stripped = raw.strip()
    if not stripped:
        return []
    if stripped.startswith("["):
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise ValueError("Expected valid JSON list or comma-separated values.") from exc
        if not isinstance(parsed, list) or not all(isinstance(item, str) for item in parsed):
            raise ValueError("Expected list of strings.")
        return [item.strip() for item in parsed if item.strip()]
    return [part.strip() for part in stripped.split(",") if part.strip()]


def _validate_origin(origin: str) -> str:
    cleaned = origin.strip().rstrip("/")
    if cleaned == "*":
        raise ValueError("Wildcard '*' CORS origin is not allowed with credentialed requests.")
    parts = urlsplit(cleaned)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise ValueError(f"Invalid CORS origin '{origin}': must be scheme://host[:port].")
    if parts.path not in ("", "/") or parts.query or parts.fragment or parts.username or parts.password:
        raise ValueError(f"Invalid CORS origin '{origin}': path, query, fragment, or credentials are not allowed.")
    return f"{parts.scheme}://{parts.netloc}"


def _validate_trusted_host(host: str) -> str:
    cleaned = host.strip()
    if not cleaned:
        raise ValueError("Trusted host entry cannot be empty.")
    if cleaned == "*":
        return "*"
    if "://" in cleaned or "/" in cleaned or "?" in cleaned or "#" in cleaned or ":" in cleaned:
        raise ValueError(f"Invalid trusted host '{host}': specify hostname only without scheme, port, or path.")
    if cleaned == "localhost" or _HOST_PATTERN.match(cleaned):
        return cleaned
    try:
        ipaddress.ip_address(cleaned)
        return cleaned
    except ValueError as exc:
        raise ValueError(f"Invalid trusted host '{host}'.") from exc


def _parse_trusted_proxy_networks(raw: Optional[str]) -> Tuple[ipaddress._BaseNetwork, ...]:
    items = _parse_list_env(raw)
    networks: List[ipaddress._BaseNetwork] = []
    for item in items:
        networks.append(ipaddress.ip_network(item, strict=False))
    return tuple(networks)


def _parse_bool(raw: Optional[str], default: bool) -> bool:
    if raw is None or raw.strip() == "":
        return default
    normalized = raw.strip().lower()
    if normalized in ("1", "true", "yes", "on"):
        return True
    if normalized in ("0", "false", "no", "off"):
        return False
    return default


def _parse_int(
    raw: Optional[str],
    default: int,
    *,
    min_value: int = 0,
    max_value: int = 3600,
) -> int:
    if raw is None or raw.strip() == "":
        return default
    try:
        parsed = int(raw.strip())
    except ValueError:
        return default
    return max(min_value, min(max_value, parsed))


def _parse_secret(raw: Optional[str]) -> Optional[str]:
    if raw is None:
        return None
    stripped = raw.strip()
    return stripped if stripped else None


class Settings:
    PROJECT_NAME: str = "LifeOS Backend API"
    VERSION: str = "0.1.0"
    API_V1_PREFIX: str = "/api/v1"
    ALGORITHM: str = "HS256"

    def __init__(self):
        self.reload_config()

    @staticmethod
    def _load_dotenv_map(dotenv_path: Optional[Path]) -> Dict[str, str]:
        if dotenv_path is None or not dotenv_path.is_file():
            return {}
        raw_values = dotenv_values(dotenv_path)
        return {
            k: v for k, v in raw_values.items() if k is not None and v is not None
        }

    @staticmethod
    def _read_env(
        key: str,
        dotenv_map: Dict[str, str],
        default: Optional[str] = None,
    ) -> Optional[str]:
        # Operating-system environment variables always take precedence over .env values.
        if key in os.environ:
            return os.environ.get(key)
        if key in dotenv_map:
            return dotenv_map.get(key)
        return default

    def reload_config(self, dotenv_path: object = _UNSET) -> None:
        """
        Load configuration parameters from OS environment and optional backend .env
        (with OS environment variables always taking precedence).
        """
        resolved_env_path = (
            DEFAULT_ENV_FILE if dotenv_path is _UNSET else dotenv_path  # type: ignore[assignment]
        )
        dotenv_map = self._load_dotenv_map(resolved_env_path)

        # Core Application & Auth Settings
        self.ENVIRONMENT: str = (
            self._read_env("ENVIRONMENT", dotenv_map, "development") or "development"
        ).strip().lower()
        raw_database_url = (
            self._read_env("DATABASE_URL", dotenv_map, f"sqlite:///{DEFAULT_DB_FILE}")
            or f"sqlite:///{DEFAULT_DB_FILE}"
        )
        self.DATABASE_URL: str = normalize_database_url(raw_database_url)
        self.DB_POOL_PRE_PING: bool = _parse_bool(
            self._read_env("DB_POOL_PRE_PING", dotenv_map, "true"),
            default=True,
        )
        self.DB_POOL_SIZE: int = _parse_int(
            self._read_env("DB_POOL_SIZE", dotenv_map, "5"),
            5,
            min_value=1,
            max_value=100,
        )
        self.DB_MAX_OVERFLOW: int = _parse_int(
            self._read_env("DB_MAX_OVERFLOW", dotenv_map, "10"),
            10,
            min_value=0,
            max_value=200,
        )
        self.DB_POOL_TIMEOUT: int = _parse_int(
            self._read_env("DB_POOL_TIMEOUT", dotenv_map, "30"),
            30,
            min_value=1,
            max_value=300,
        )
        self.DB_POOL_RECYCLE: int = _parse_int(
            self._read_env("DB_POOL_RECYCLE", dotenv_map, "1800"),
            1800,
            min_value=30,
            max_value=86400,
        )
        self.DB_CONNECT_TIMEOUT: int = _parse_int(
            self._read_env("DB_CONNECT_TIMEOUT", dotenv_map, "10"),
            10,
            min_value=1,
            max_value=120,
        )

        self.ACCESS_TOKEN_EXPIRE_MINUTES: int = _parse_int(
            self._read_env("ACCESS_TOKEN_EXPIRE_MINUTES", dotenv_map, "15"),
            15,
            min_value=1,
            max_value=1440,
        )
        self.REFRESH_TOKEN_EXPIRE_DAYS: int = _parse_int(
            self._read_env("REFRESH_TOKEN_EXPIRE_DAYS", dotenv_map, "30"),
            7,
            min_value=1,
            max_value=365,
        )
        self.REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS: int = _parse_int(
            self._read_env(
                "REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS", dotenv_map, "10"
            ),
            10,
            min_value=0,
            max_value=300,
        )

        # HTTP Security: CORS & Trusted Hosts
        self._raw_cors_allowed_origins: Optional[str] = self._read_env(
            "CORS_ALLOWED_ORIGINS", dotenv_map
        )
        self.CORS_ALLOW_CREDENTIALS: bool = _parse_bool(
            self._read_env("CORS_ALLOW_CREDENTIALS", dotenv_map, "true"),
            default=True,
        )
        self._cors_config_error: Optional[str] = None
        if self._raw_cors_allowed_origins and self._raw_cors_allowed_origins.strip():
            try:
                self.CORS_ALLOWED_ORIGINS: List[str] = [
                    _validate_origin(item)
                    for item in _parse_list_env(self._raw_cors_allowed_origins)
                ]
            except ValueError as exc:
                self.CORS_ALLOWED_ORIGINS = []
                self._cors_config_error = str(exc)
            self.CORS_ALLOW_ORIGIN_REGEX: Optional[str] = None
        elif self.ENVIRONMENT in STRICT_ENVIRONMENTS:
            self.CORS_ALLOWED_ORIGINS = []
            self.CORS_ALLOW_ORIGIN_REGEX = None
        else:
            self.CORS_ALLOWED_ORIGINS = list(DEFAULT_DEV_CORS_ORIGINS)
            self.CORS_ALLOW_ORIGIN_REGEX = DEFAULT_DEV_CORS_ORIGIN_REGEX

        self._raw_trusted_hosts: Optional[str] = self._read_env(
            "TRUSTED_HOSTS", dotenv_map
        )
        self._trusted_hosts_config_error: Optional[str] = None
        if self._raw_trusted_hosts and self._raw_trusted_hosts.strip():
            try:
                self.TRUSTED_HOSTS: List[str] = [
                    _validate_trusted_host(item)
                    for item in _parse_list_env(self._raw_trusted_hosts)
                ]
            except ValueError as exc:
                self.TRUSTED_HOSTS = []
                self._trusted_hosts_config_error = str(exc)
        elif self.ENVIRONMENT in STRICT_ENVIRONMENTS:
            self.TRUSTED_HOSTS = []
        else:
            # Local development keeps LAN IPs, tunnels, localhost, and testserver usable
            self.TRUSTED_HOSTS = ["*"]

        # Rate Limiting & Proxy Trust Settings
        default_rate_limit_enabled = self.ENVIRONMENT in STRICT_ENVIRONMENTS
        self.RATE_LIMIT_ENABLED: bool = _parse_bool(
            self._read_env(
                "RATE_LIMIT_ENABLED",
                dotenv_map,
                "true" if default_rate_limit_enabled else "false",
            ),
            default=default_rate_limit_enabled,
        )
        default_rate_limit_storage = (
            "" if self.ENVIRONMENT in STRICT_ENVIRONMENTS else "memory://"
        )
        self.RATE_LIMIT_STORAGE_URL: str = (
            self._read_env("RATE_LIMIT_STORAGE_URL", dotenv_map, default_rate_limit_storage)
            or default_rate_limit_storage
        ).strip()
        self.WEB_CONCURRENCY: int = _parse_int(
            self._read_env("WEB_CONCURRENCY", dotenv_map, "1"),
            1,
            min_value=1,
            max_value=128,
        )
        self.ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT: bool = _parse_bool(
            self._read_env("ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT", dotenv_map, "false"),
            default=False,
        )
        self.RATE_LIMIT_TRUST_PROXY_HEADERS: bool = _parse_bool(
            self._read_env("RATE_LIMIT_TRUST_PROXY_HEADERS", dotenv_map, "false"),
            default=False,
        )
        self._trusted_proxy_config_error: Optional[str] = None
        try:
            self.TRUSTED_PROXY_NETWORKS = _parse_trusted_proxy_networks(
                self._read_env("TRUSTED_PROXY_IPS", dotenv_map)
            )
        except ValueError as exc:
            self.TRUSTED_PROXY_NETWORKS = ()
            self._trusted_proxy_config_error = str(exc)

        self.RATE_LIMIT_AUTH_REGISTER: str = (
            self._read_env("RATE_LIMIT_AUTH_REGISTER", dotenv_map, "5/minute")
            or "5/minute"
        ).strip()
        self.RATE_LIMIT_AUTH_LOGIN: str = (
            self._read_env("RATE_LIMIT_AUTH_LOGIN", dotenv_map, "10/minute")
            or "10/minute"
        ).strip()
        self.RATE_LIMIT_AUTH_TOKEN: str = (
            self._read_env("RATE_LIMIT_AUTH_TOKEN", dotenv_map, "10/minute")
            or "10/minute"
        ).strip()
        self.RATE_LIMIT_AUTH_REFRESH: str = (
            self._read_env("RATE_LIMIT_AUTH_REFRESH", dotenv_map, "30/minute")
            or "30/minute"
        ).strip()
        self.RATE_LIMIT_AI_CHAT: str = (
            self._read_env("RATE_LIMIT_AI_CHAT", dotenv_map, "20/minute")
            or "20/minute"
        ).strip()

        env = self.ENVIRONMENT
        secret = _parse_secret(self._read_env("SECRET_KEY", dotenv_map))

        if env in STRICT_ENVIRONMENTS:
            # Keep None when unset in strict environments so maintenance scripts (migrations/cleanup)
            # can validate DB config without JWT keys, while web startup & JWT helpers fail closed.
            self.SECRET_KEY: Optional[str] = secret  # type: ignore[assignment]
        else:
            self.SECRET_KEY = secret or DEV_SECRET_FALLBACK

        # AI Orchestration & Provider Settings (Disabled by default; missing keys allowed)
        self.AI_ENABLED: bool = _parse_bool(
            self._read_env("AI_ENABLED", dotenv_map, "false"),
            default=False,
        )
        raw_provider = (
            self._read_env("AI_DEFAULT_PROVIDER", dotenv_map, "groq") or "groq"
        ).strip().lower()
        self.AI_DEFAULT_PROVIDER: str = raw_provider if raw_provider else "groq"

        provider_fallback_model = DEFAULT_MODEL_BY_PROVIDER.get(
            self.AI_DEFAULT_PROVIDER, "openai/gpt-oss-20b"
        )
        raw_model = self._read_env("AI_DEFAULT_MODEL", dotenv_map)
        cleaned_model = raw_model.strip() if raw_model is not None else ""
        self._ai_default_model_explicit: bool = bool(cleaned_model)
        self.AI_DEFAULT_MODEL: str = (
            cleaned_model if cleaned_model else provider_fallback_model
        )

        # Server-only provider API keys (never included in API responses or __repr__)
        self.GROQ_API_KEY: Optional[str] = _parse_secret(
            self._read_env("GROQ_API_KEY", dotenv_map)
        )
        self.GROQ_ZDR_ENABLED: bool = _parse_bool(
            self._read_env("GROQ_ZDR_ENABLED", dotenv_map, "false"),
            default=False,
        )

        self.OPENROUTER_API_KEY: Optional[str] = _parse_secret(
            self._read_env("OPENROUTER_API_KEY", dotenv_map)
        )
        self.OPENROUTER_ENFORCE_ZDR: bool = _parse_bool(
            self._read_env("OPENROUTER_ENFORCE_ZDR", dotenv_map, "true"),
            default=True,
        )

        self.GEMINI_API_KEY: Optional[str] = _parse_secret(
            self._read_env("GEMINI_API_KEY", dotenv_map)
        )
        raw_gemini_tier = (
            self._read_env("GEMINI_API_TIER", dotenv_map, "free") or "free"
        ).strip().lower()
        self.GEMINI_API_TIER: str = (
            raw_gemini_tier if raw_gemini_tier in VALID_GEMINI_TIERS else "free"
        )

        # Request timeout, retries & context limits
        self.AI_REQUEST_TIMEOUT_SECONDS: int = _parse_int(
            self._read_env("AI_REQUEST_TIMEOUT_SECONDS", dotenv_map, "30"),
            30,
            min_value=1,
            max_value=300,
        )
        self.AI_MAX_RETRIES: int = _parse_int(
            self._read_env("AI_MAX_RETRIES", dotenv_map, "2"),
            2,
            min_value=0,
            max_value=5,
        )
        self.AI_MAX_CONTEXT_MESSAGES: int = _parse_int(
            self._read_env("AI_MAX_CONTEXT_MESSAGES", dotenv_map, "16"),
            16,
            min_value=0,
            max_value=100,
        )

    @property
    def is_production(self) -> bool:
        env = (
            os.getenv("ENVIRONMENT")
            or getattr(self, "ENVIRONMENT", "development")
        ).strip().lower()
        return env in PRODUCTION_ENVIRONMENTS

    @property
    def is_strict_env(self) -> bool:
        env = (
            os.getenv("ENVIRONMENT")
            or getattr(self, "ENVIRONMENT", "development")
        ).strip().lower()
        return env in STRICT_ENVIRONMENTS

    def get_non_secret_ai_summary(self) -> Dict[str, object]:
        """
        Return strictly non-secret AI configuration diagnostics.
        """
        return {
            "ai_enabled": self.AI_ENABLED,
            "default_provider": self.AI_DEFAULT_PROVIDER,
            "default_model": self.AI_DEFAULT_MODEL,
            "groq_configured": bool(self.GROQ_API_KEY),
            "groq_zdr_configured": self.GROQ_ZDR_ENABLED,
            "openrouter_configured": bool(self.OPENROUTER_API_KEY),
            "openrouter_enforce_zdr": self.OPENROUTER_ENFORCE_ZDR,
            "gemini_configured": bool(self.GEMINI_API_KEY),
            "gemini_api_tier": self.GEMINI_API_TIER,
            "request_timeout_seconds": self.AI_REQUEST_TIMEOUT_SECONDS,
            "max_retries": self.AI_MAX_RETRIES,
            "max_context_messages": self.AI_MAX_CONTEXT_MESSAGES,
        }

    def __repr__(self) -> str:
        return (
            f"Settings(ENVIRONMENT={self.ENVIRONMENT!r}, "
            f"AI_ENABLED={self.AI_ENABLED!r}, "
            f"AI_DEFAULT_PROVIDER={self.AI_DEFAULT_PROVIDER!r}, "
            f"SECRET_KEY='[REDACTED]', DATABASE_URL='[REDACTED]', GROQ_API_KEY='[REDACTED]', "
            f"OPENROUTER_API_KEY='[REDACTED]', GEMINI_API_KEY='[REDACTED]')"
        )

    @staticmethod
    def _validate_production_secret(secret: str | None) -> None:
        """
        Validate that the production SECRET_KEY is explicitly configured and cryptographically strong.
        """
        if not secret:
            raise RuntimeError(
                "CRITICAL: Production deployment requires an explicitly configured SECRET_KEY environment variable."
            )
        lowered = secret.lower()
        if secret == DEV_SECRET_FALLBACK or "dev-only" in lowered or "insecure" in lowered:
            raise RuntimeError(
                "CRITICAL: Insecure development default SECRET_KEY cannot be used in production mode."
            )
        if any(marker in lowered for marker in PLACEHOLDER_SECRET_MARKERS):
            raise RuntimeError(
                "CRITICAL: Placeholder SECRET_KEY cannot be used in strict deployment mode."
            )
        if len(secret) < 32:
            raise RuntimeError(
                "CRITICAL: Production SECRET_KEY must be at least 32 characters long."
            )

    @staticmethod
    def _validate_rule_string(label: str, raw: str) -> None:
        parts = [p.strip() for p in raw.split("/", 1)]
        if len(parts) != 2 or not parts[0].isdigit() or int(parts[0]) <= 0:
            raise RuntimeError(
                f"CRITICAL: Invalid rate-limit expression for {label} ('{raw}'); expected '<count>/<unit>'."
            )
        unit = parts[1].lower().rstrip("s")
        if unit not in ("second", "minute", "hour", "day"):
            raise RuntimeError(
                f"CRITICAL: Unsupported rate-limit window unit in {label} ('{raw}')."
            )

    def _validate_strict_deployment_settings(self) -> None:
        if self._cors_config_error:
            raise RuntimeError(f"CRITICAL: Invalid CORS_ALLOWED_ORIGINS configuration: {self._cors_config_error}")
        if self._trusted_hosts_config_error:
            raise RuntimeError(f"CRITICAL: Invalid TRUSTED_HOSTS configuration: {self._trusted_hosts_config_error}")
        if self._trusted_proxy_config_error:
            raise RuntimeError(f"CRITICAL: Invalid TRUSTED_PROXY_IPS configuration: {self._trusted_proxy_config_error}")

        for label, value in (
            ("RATE_LIMIT_AUTH_REGISTER", self.RATE_LIMIT_AUTH_REGISTER),
            ("RATE_LIMIT_AUTH_LOGIN", self.RATE_LIMIT_AUTH_LOGIN),
            ("RATE_LIMIT_AUTH_TOKEN", self.RATE_LIMIT_AUTH_TOKEN),
            ("RATE_LIMIT_AUTH_REFRESH", self.RATE_LIMIT_AUTH_REFRESH),
            ("RATE_LIMIT_AI_CHAT", self.RATE_LIMIT_AI_CHAT),
        ):
            self._validate_rule_string(label, value)

        if self.ENVIRONMENT not in STRICT_ENVIRONMENTS:
            return

        self._validate_production_secret(self.SECRET_KEY)

        if self.DATABASE_URL.startswith("sqlite"):
            raise RuntimeError(
                f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires a non-SQLite DATABASE_URL (PostgreSQL)."
            )
        if not self.DATABASE_URL.startswith("postgresql+psycopg://"):
            raise RuntimeError(
                f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires a PostgreSQL DATABASE_URL."
            )

        if not self.CORS_ALLOWED_ORIGINS:
            raise RuntimeError(
                f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires explicit non-empty CORS_ALLOWED_ORIGINS."
            )

        if not self.TRUSTED_HOSTS or "*" in self.TRUSTED_HOSTS:
            raise RuntimeError(
                f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires explicit TRUSTED_HOSTS without wildcard '*'."
            )

        if not self.RATE_LIMIT_ENABLED:
            raise RuntimeError(
                f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires RATE_LIMIT_ENABLED=true."
            )

        storage = self.RATE_LIMIT_STORAGE_URL.lower()
        if storage == "database":
            return
        if storage == "memory://":
            if (
                self.ENVIRONMENT in ("staging", "stage")
                and self.ALLOW_SINGLE_WORKER_MEMORY_RATE_LIMIT
                and self.WEB_CONCURRENCY == 1
            ):
                return
            raise RuntimeError(
                f"CRITICAL: Process-local memory:// rate limiting is forbidden in ENVIRONMENT={self.ENVIRONMENT!r}. "
                "Configure RATE_LIMIT_STORAGE_URL=database (shared PostgreSQL table)."
            )
        raise RuntimeError(
            f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires RATE_LIMIT_STORAGE_URL=database "
            "(got unsupported or missing rate-limit storage configuration)."
        )

    def validate_database_maintenance_config(self) -> None:
        """
        Validate configuration needed for out-of-band DB maintenance commands
        (Alembic migrations, bounded rate-limit cleanup) without requiring web/JWT secrets.
        Still fails closed in staging/production when PostgreSQL DATABASE_URL is missing or SQLite.
        """
        self.reload_config()
        if not self.DATABASE_URL or not self.DATABASE_URL.strip():
            raise RuntimeError("CRITICAL: DATABASE_URL is not configured.")
        if self.ENVIRONMENT in STRICT_ENVIRONMENTS:
            if self.DATABASE_URL.startswith("sqlite"):
                raise RuntimeError(
                    f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires a non-SQLite PostgreSQL DATABASE_URL."
                )
            if not self.DATABASE_URL.startswith("postgresql+psycopg://"):
                raise RuntimeError(
                    f"CRITICAL: ENVIRONMENT={self.ENVIRONMENT!r} requires a PostgreSQL DATABASE_URL."
                )
        elif not (
            self.DATABASE_URL.startswith("sqlite")
            or self.DATABASE_URL.startswith("postgresql+psycopg://")
        ):
            raise RuntimeError("CRITICAL: Unsupported DATABASE_URL scheme.")

    def validate_production_config(self) -> None:
        """
        Validate startup configuration.
        Fails fast in staging/production when secrets, database, CORS, trusted hosts,
        or rate-limit storage settings are insecure or incomplete.
        Missing AI API keys never block startup (AI remains disabled/unavailable safely).
        """
        self.reload_config()
        self._validate_strict_deployment_settings()


settings = Settings()
