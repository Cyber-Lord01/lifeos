import os
from pathlib import Path
from typing import Dict, Optional

from dotenv import dotenv_values

# Resolve base backend directory
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_FILE = BACKEND_DIR / "lifeos.db"
DEFAULT_ENV_FILE = BACKEND_DIR / ".env"
_UNSET = object()

# Development-only fallback secret (strictly forbidden in production)
DEV_SECRET_FALLBACK = "lifeos-dev-only-insecure-secret-key-32-bytes-minimum-dev"

VALID_AI_PROVIDERS = ("groq", "openrouter", "gemini")
VALID_GEMINI_TIERS = ("free", "paid")
DEFAULT_MODEL_BY_PROVIDER = {
    "groq": "openai/gpt-oss-20b",
    "openrouter": "anthropic/claude-3.5-sonnet",
    "gemini": "gemini-2.5-flash",
}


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
        self.DATABASE_URL: str = (
            self._read_env("DATABASE_URL", dotenv_map, f"sqlite:///{DEFAULT_DB_FILE}")
            or f"sqlite:///{DEFAULT_DB_FILE}"
        )
        self.ACCESS_TOKEN_EXPIRE_MINUTES: int = _parse_int(
            self._read_env("ACCESS_TOKEN_EXPIRE_MINUTES", dotenv_map, "15"),
            15,
            min_value=1,
            max_value=1440,
        )
        self.REFRESH_TOKEN_EXPIRE_DAYS: int = _parse_int(
            self._read_env("REFRESH_TOKEN_EXPIRE_DAYS", dotenv_map, "7"),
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

        env = self.ENVIRONMENT
        secret = self._read_env("SECRET_KEY", dotenv_map)

        if env in ("production", "prod"):
            self._validate_production_secret(secret)
            self.SECRET_KEY = secret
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
        env = os.getenv("ENVIRONMENT", getattr(self, "ENVIRONMENT", "development")).lower()
        return env in ("production", "prod")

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
            f"SECRET_KEY='[REDACTED]', GROQ_API_KEY='[REDACTED]', "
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
        if secret == DEV_SECRET_FALLBACK or "dev-only" in secret.lower() or "insecure" in secret.lower():
            raise RuntimeError(
                "CRITICAL: Insecure development default SECRET_KEY cannot be used in production mode."
            )
        if len(secret) < 32:
            raise RuntimeError(
                "CRITICAL: Production SECRET_KEY must be at least 32 characters long."
            )

    def validate_production_config(self) -> None:
        """
        Validate production configuration upon application startup.
        Fails fast if production configuration is insecure.
        Missing AI API keys never block startup (AI remains disabled/unavailable safely).
        """
        self.reload_config()


settings = Settings()
