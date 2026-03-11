"""FastAPI application entry point."""
import structlog
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded

from app.api.routes import audit, auth, chat, documents, health, organizations, users
from app.core.config import settings
from app.core.limiter import limiter
from app.models.user import Base
from app.models import organization as _org_models  # noqa: F401 – registers ORM classes
from app.api.deps import _engine as async_engine
from app.middleware.logging import LoggingMiddleware

structlog.configure(
    processors=[
        structlog.contextvars.merge_contextvars,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.dev.ConsoleRenderer() if settings.DEBUG else structlog.processors.JSONRenderer(),
    ]
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create DB tables on startup (use Alembic for production migrations)
    async with async_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

# ---------------------------------------------------------------------------
# Prometheus metrics  (/metrics)
# ---------------------------------------------------------------------------
if settings.METRICS_ENABLED:
    from app.core.telemetry import init_tracing

    _instrumentator = (
        Instrumentator(
            should_group_status_codes=False,
            excluded_handlers=["/health", "/metrics"],
        )
        .instrument(app)
    )

    @app.on_event("startup")
    async def _expose_metrics():
        _instrumentator.expose(app, endpoint="/metrics", include_in_schema=False)
        init_tracing(app)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)

app.add_middleware(LoggingMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

API_PREFIX = "/api/v1"
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(organizations.router, prefix=API_PREFIX)
app.include_router(documents.router, prefix=API_PREFIX)
app.include_router(chat.router, prefix=API_PREFIX)
app.include_router(audit.router, prefix=API_PREFIX)
app.include_router(users.router, prefix=API_PREFIX)
app.include_router(health.router)  # /health (no prefix — used by k8s probes)
