import json
import logging
import re
import sys
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure virtualenv site-packages are available even if run with system python3
_backend_dir = Path(__file__).resolve().parent
_venv_site_packages = _backend_dir / "venv" / "lib" / f"python{sys.version_info.major}.{sys.version_info.minor}" / "site-packages"
if _venv_site_packages.exists() and str(_venv_site_packages) not in sys.path:
    sys.path.insert(0, str(_venv_site_packages))

from fastapi import Depends, FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session
from starlette.datastructures import Headers, MutableHeaders
from app.ai.errors import sanitize_error_message
from app.core.config import STRICT_ENVIRONMENTS, settings
from app.core.database import (
    check_database_readiness,
    dispose_engine,
    get_db,
)
from app.core.rate_limit import is_trusted_proxy_peer
from app.api.v1.endpoints import ai, auth, calendar_events, finance, tasks

http_logger = logging.getLogger("lifeos.http")
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._:-]{1,64}$")
_STRICT_BLOCKED_DOC_PATHS = frozenset({
    "/docs",
    "/docs/oauth2-redirect",
    "/redoc",
    "/openapi.json",
})
_SENSITIVE_NO_STORE_PREFIXES = ("/api/v1/auth", "/api/v1/ai")


def _normalize_doc_path(path: str) -> str:
    collapsed = re.sub(r"/+", "/", (path or "/")).rstrip("/")
    return (collapsed or "/").lower()


def _is_strict_settings(app_settings=settings) -> bool:
    env = str(getattr(app_settings, "ENVIRONMENT", "development") or "development").strip().lower()
    return env in STRICT_ENVIRONMENTS or bool(getattr(app_settings, "is_strict_env", False))

# Compatibility: Ensure _IncludedRouter exposes .path so inspecting app.routes works across all FastAPI versions
try:
    from fastapi.routing import _IncludedRouter
    if not hasattr(_IncludedRouter, "path"):
        _IncludedRouter.path = property(lambda self: getattr(self.include_context, "prefix", ""))
except ImportError:
    pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Application startup: validate critical configuration (migrations run explicitly out-of-band)
    settings.validate_production_config()
    try:
        yield
    finally:
        dispose_engine()


class _DynamicCORSMiddleware:
    """Delegate CORS enforcement to Starlette CORSMiddleware using live Settings."""

    def __init__(self, inner_app):
        self._inner_app = inner_app
        self._cached_key = None
        self._middleware = None

    def _get_middleware(self):
        key = (
            tuple(settings.CORS_ALLOWED_ORIGINS),
            settings.CORS_ALLOW_ORIGIN_REGEX,
            bool(settings.CORS_ALLOW_CREDENTIALS),
        )
        if key != self._cached_key or self._middleware is None:
            self._middleware = CORSMiddleware(
                self._inner_app,
                allow_origins=list(settings.CORS_ALLOWED_ORIGINS),
                allow_origin_regex=settings.CORS_ALLOW_ORIGIN_REGEX,
                allow_credentials=settings.CORS_ALLOW_CREDENTIALS,
                allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                allow_headers=["*"],
            )
            self._cached_key = key
        return self._middleware

    async def __call__(self, scope, receive, send):
        middleware = self._get_middleware()
        await middleware(scope, receive, send)


class _DynamicTrustedHostMiddleware:
    """Delegate Host header validation to Starlette TrustedHostMiddleware using live Settings."""

    def __init__(self, inner_app):
        self._inner_app = inner_app
        self._cached_key = None
        self._middleware = None

    def _get_middleware(self):
        key = tuple(settings.TRUSTED_HOSTS)
        if key != self._cached_key or self._middleware is None:
            self._middleware = TrustedHostMiddleware(
                self._inner_app,
                allowed_hosts=list(settings.TRUSTED_HOSTS),
            )
            self._cached_key = key
        return self._middleware

    async def __call__(self, scope, receive, send):
        middleware = self._get_middleware()
        await middleware(scope, receive, send)


class _SafeUnhandledExceptionMiddleware:
    """
    Convert unhandled router/endpoint exceptions into a safe generic HTTP 500 JSON response
    inside CORS and security middleware so 500 responses still receive CORS, X-Request-ID,
    and HTTP security headers without leaking internal exception messages or stack traces.
    Re-raises after emitting the response so outer logging and test harnesses observe it.
    """

    def __init__(self, inner_app):
        self._inner_app = inner_app

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self._inner_app(scope, receive, send)
            return

        response_started = False

        async def tracked_send(message):
            nonlocal response_started
            if message.get("type") == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self._inner_app(scope, receive, tracked_send)
        except Exception:
            if not response_started:
                error_response = JSONResponse(
                    status_code=500,
                    content={"detail": "Internal Server Error"},
                )
                await error_response(scope, receive, tracked_send)
            raise


class _SecurityAndCorrelationMiddleware:
    """
    Attach validated/generated X-Request-ID correlation IDs, emit HTTP security
    headers safely, restrict docs endpoints in strict environments, and log compact
    structured HTTP telemetry without exposing credentials, headers, or bodies.
    """

    def __init__(self, inner_app):
        self._inner_app = inner_app

    @staticmethod
    def _resolve_request_id(headers: Headers) -> str:
        raw_id = headers.get("x-request-id", "").strip()
        if raw_id and _REQUEST_ID_RE.match(raw_id):
            return raw_id
        return f"req-{uuid.uuid4().hex[:16]}"

    @staticmethod
    def _is_https_request(scope, headers: Headers) -> bool:
        if str(scope.get("scheme", "")).lower() == "https":
            return True
        client = scope.get("client")
        peer_ip = client[0] if client and len(client) > 0 and client[0] else ""
        if peer_ip and is_trusted_proxy_peer(peer_ip, app_settings=settings):
            # Ingress trust model: TLS proxy identity is governed strictly by TRUSTED_PROXY_IPS
            # (independent of RATE_LIMIT_TRUST_PROXY_HEADERS). Proxies must overwrite
            # X-Forwarded-Proto at the TLS boundary; conflicting or empty multi-hop/header values fail closed.
            proto_lines = headers.getlist("x-forwarded-proto")
            proto_hops = [
                part.strip().lower()
                for line in proto_lines
                for part in line.split(",")
            ]
            if proto_hops and all(hop == "https" for hop in proto_hops):
                return True
        return False

    @staticmethod
    def _log_http_event(
        *,
        status_code: int,
        request_id: str,
        method: str,
        path: str,
        route: str,
        duration_ms: float,
        error_type: str | None = None,
    ) -> None:
        try:
            payload = {
                "event": "http_unhandled_error" if error_type else "http_request",
                "request_id": request_id,
                "method": method,
                "path": path,
                "route": route,
                "status_code": status_code,
                "duration_ms": duration_ms,
            }
            if error_type:
                payload["error_type"] = error_type
            serialized = json.dumps(payload, sort_keys=True)
            if error_type or status_code >= 500:
                http_logger.error(serialized)
            elif status_code in (401, 403, 429):
                http_logger.warning(serialized)
            else:
                http_logger.info(serialized)
        except Exception:
            # Never break HTTP responses or emit recursive logs when a logging handler fails.
            return

    async def __call__(self, scope, receive, send):
        if scope.get("type") != "http":
            await self._inner_app(scope, receive, send)
            return

        req_headers = Headers(scope=scope)
        request_id = self._resolve_request_id(req_headers)
        scope.setdefault("state", {})["request_id"] = request_id

        method = str(scope.get("method", "GET")).upper()
        path = str(scope.get("path", "/"))
        strict_mode = _is_strict_settings(settings)
        is_https = strict_mode and self._is_https_request(scope, req_headers)
        started_at = time.perf_counter()
        response_status = 500
        response_started = False

        async def send_with_security_headers(message):
            nonlocal response_status, response_started
            if message.get("type") == "http.response.start":
                response_started = True
                response_status = int(message.get("status", 200))
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
                headers.setdefault("X-Content-Type-Options", "nosniff")
                headers.setdefault("X-Frame-Options", "DENY")
                headers.setdefault("Referrer-Policy", "no-referrer")
                if any(path.startswith(prefix) for prefix in _SENSITIVE_NO_STORE_PREFIXES):
                    headers.setdefault("Cache-Control", "no-store")
                if is_https:
                    headers.setdefault(
                        "Strict-Transport-Security",
                        "max-age=31536000; includeSubDomains",
                    )
            await send(message)

        try:
            if strict_mode and _normalize_doc_path(path) in _STRICT_BLOCKED_DOC_PATHS:
                blocked_res = JSONResponse(status_code=404, content={"detail": "Not Found"})
                await blocked_res(scope, receive, send_with_security_headers)
                duration_ms = round((time.perf_counter() - started_at) * 1000.0, 2)
                self._log_http_event(
                    status_code=response_status,
                    request_id=request_id,
                    method=method,
                    path=path,
                    route=path,
                    duration_ms=duration_ms,
                )
                return

            await self._inner_app(scope, receive, send_with_security_headers)
        except Exception as exc:
            if not response_started:
                fallback_res = JSONResponse(
                    status_code=500,
                    content={"detail": "Internal Server Error"},
                )
                await fallback_res(scope, receive, send_with_security_headers)
            duration_ms = round((time.perf_counter() - started_at) * 1000.0, 2)
            route_obj = scope.get("route")
            route_path = getattr(route_obj, "path", None) or path
            self._log_http_event(
                status_code=500,
                request_id=request_id,
                method=method,
                path=path,
                route=route_path,
                duration_ms=duration_ms,
                error_type=type(exc).__name__,
            )
            raise

        duration_ms = round((time.perf_counter() - started_at) * 1000.0, 2)
        route_obj = scope.get("route")
        route_path = getattr(route_obj, "path", None) or path
        self._log_http_event(
            status_code=response_status,
            request_id=request_id,
            method=method,
            path=path,
            route=route_path,
            duration_ms=duration_ms,
        )


def create_app(app_settings=settings) -> FastAPI:
    strict = _is_strict_settings(app_settings)
    fastapi_app = FastAPI(
        title="LifeOS Backend API",
        description="Core API servicing tasks, finance, calendar, and AI assistant.",
        version="0.1.0",
        lifespan=lifespan,
        docs_url=None if strict else "/docs",
        redoc_url=None if strict else "/redoc",
        openapi_url=None if strict else "/openapi.json",
    )

    @fastapi_app.exception_handler(RequestValidationError)
    async def sanitized_validation_exception_handler(
        request: Request, exc: RequestValidationError
    ):
        """
        Prevent validation error responses on AI endpoints from echoing raw submitted
        request payloads (prompts, keys, or disallowed JSON fields) back to clients.
        Other modules preserve standard FastAPI validation behavior untouched.
        """
        if request.url.path.startswith("/api/v1/ai"):
            sanitized_errors = []
            for err in exc.errors():
                sanitized_loc = [
                    sanitize_error_message(item) if isinstance(item, str) else item
                    for item in err.get("loc", ())
                ]
                sanitized_errors.append(
                    {
                        "type": err.get("type", "validation_error"),
                        "loc": sanitized_loc,
                        "msg": sanitize_error_message(
                            str(err.get("msg", "Invalid request payload."))
                        ),
                    }
                )
            return JSONResponse(
                status_code=422,
                content={
                    "detail": sanitized_errors,
                    "error_code": "invalid_ai_request",
                },
            )
        return await request_validation_exception_handler(request, exc)

    # Middleware execution order (outer -> inner):
    # SecurityHeadersAndCorrelation -> TrustedHost -> CORS -> SafeUnhandledException -> Router
    fastapi_app.add_middleware(_SafeUnhandledExceptionMiddleware)
    fastapi_app.add_middleware(_DynamicCORSMiddleware)
    fastapi_app.add_middleware(_DynamicTrustedHostMiddleware)
    fastapi_app.add_middleware(_SecurityAndCorrelationMiddleware)

    fastapi_app.include_router(auth.router, prefix="/api/v1/auth", tags=["Authentication"])
    fastapi_app.include_router(tasks.router, prefix="/api/v1/tasks", tags=["Tasks"])
    fastapi_app.include_router(
        calendar_events.router, prefix="/api/v1/calendar/events", tags=["Calendar"]
    )
    fastapi_app.include_router(finance.router, prefix="/api/v1/finance", tags=["Finance"])
    fastapi_app.include_router(ai.router, prefix="/api/v1/ai", tags=["AI"])

    @fastapi_app.get("/health", tags=["System"])
    def health_check():
        """Lightweight process liveness probe (does not require database connectivity)."""
        return {
            "status": "online",
            "app": "LifeOS API",
            "version": "0.1.0",
        }

    @fastapi_app.get("/ready", tags=["System"])
    def readiness_check(db: Session = Depends(get_db)):
        """Database-backed readiness probe executing a lightweight SELECT 1 check."""
        try:
            check_database_readiness(db)
        except Exception:
            return JSONResponse(
                status_code=503,
                content={
                    "status": "not_ready",
                    "app": "LifeOS API",
                    "version": "0.1.0",
                    "checks": {"database": "unavailable"},
                },
            )
        return {
            "status": "ready",
            "app": "LifeOS API",
            "version": "0.1.0",
            "checks": {"database": "ok"},
        }

    @fastapi_app.get("/", tags=["System"])
    def read_root():
        if _is_strict_settings(settings):
            return {"message": "Welcome to LifeOS Backend API"}
        return {
            "message": "Welcome to LifeOS Backend API",
            "docs_url": "/docs",
        }

    return fastapi_app


app = create_app(settings)
