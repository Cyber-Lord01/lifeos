import sys
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure virtualenv site-packages are available even if run with system python3
_backend_dir = Path(__file__).resolve().parent
_venv_site_packages = _backend_dir / "venv" / "lib" / f"python{sys.version_info.major}.{sys.version_info.minor}" / "site-packages"
if _venv_site_packages.exists() and str(_venv_site_packages) not in sys.path:
    sys.path.insert(0, str(_venv_site_packages))

from fastapi import FastAPI, Request
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.ai.errors import sanitize_error_message
from app.core.config import settings
from app.core.database import ensure_database_migrated, get_db
from app.api.v1.endpoints import ai, auth, calendar_events, finance, tasks

# Compatibility: Ensure _IncludedRouter exposes .path so inspecting app.routes works across all FastAPI versions
try:
    from fastapi.routing import _IncludedRouter
    if not hasattr(_IncludedRouter, "path"):
        _IncludedRouter.path = property(lambda self: getattr(self.include_context, "prefix", ""))
except ImportError:
    pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Application startup: validate critical production configuration
    settings.validate_production_config()
    if get_db not in app.dependency_overrides:
        ensure_database_migrated()
    yield


app = FastAPI(
    title="LifeOS Backend API",
    description="Core API servicing tasks, finance, calendar, and AI assistant.",
    version="0.1.0",
    lifespan=lifespan,
)


@app.exception_handler(RequestValidationError)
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
                    "msg": sanitize_error_message(str(err.get("msg", "Invalid request payload."))),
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

# Enable CORS for development, web testing, and mobile clients
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Connect modular routers with clean prefixes and documentation tags
app.include_router(auth.router, prefix="/api/v1/auth", tags=["Authentication"])
app.include_router(tasks.router, prefix="/api/v1/tasks", tags=["Tasks"])
app.include_router(calendar_events.router, prefix="/api/v1/calendar/events", tags=["Calendar"])
app.include_router(finance.router, prefix="/api/v1/finance", tags=["Finance"])
app.include_router(ai.router, prefix="/api/v1/ai", tags=["AI"])


@app.get("/health", tags=["System"])
def health_check():
    return {
        "status": "online",
        "app": "LifeOS API",
        "version": "0.1.0",
    }


@app.get("/", tags=["System"])
def read_root():
    return {
        "message": "Welcome to LifeOS Backend API",
        "docs_url": "/docs",
    }
