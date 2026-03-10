"""Detailed health-check endpoint for load-balancer and k8s probes."""
import asyncio
import time

import redis.asyncio as aioredis
from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import text

from app.api.deps import _engine as db_engine
from app.core.config import settings

router = APIRouter(tags=["health"])


class ServiceStatus(BaseModel):
    ok: bool
    latency_ms: float | None = None
    error: str | None = None


class HealthResponse(BaseModel):
    status: str               # "healthy" | "degraded" | "unhealthy"
    version: str
    services: dict[str, ServiceStatus]


async def _check_db() -> ServiceStatus:
    start = time.perf_counter()
    try:
        async with db_engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
        return ServiceStatus(ok=True, latency_ms=round((time.perf_counter() - start) * 1000, 2))
    except Exception as exc:  # noqa: BLE001
        return ServiceStatus(ok=False, error=str(exc))


async def _check_redis() -> ServiceStatus:
    start = time.perf_counter()
    try:
        r = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=2)
        await r.ping()
        await r.aclose()
        return ServiceStatus(ok=True, latency_ms=round((time.perf_counter() - start) * 1000, 2))
    except Exception as exc:  # noqa: BLE001
        return ServiceStatus(ok=False, error=str(exc))


async def _check_chroma() -> ServiceStatus:
    import httpx
    start = time.perf_counter()
    url = f"http://{settings.CHROMA_HOST}:{settings.CHROMA_PORT}/api/v1/heartbeat"
    try:
        async with httpx.AsyncClient(timeout=2) as client:
            resp = await client.get(url)
            resp.raise_for_status()
        return ServiceStatus(ok=True, latency_ms=round((time.perf_counter() - start) * 1000, 2))
    except Exception as exc:  # noqa: BLE001
        return ServiceStatus(ok=False, error=str(exc))


@router.get("/health", response_model=HealthResponse)
async def health():
    """Aggregate health of all downstream dependencies."""
    db_status, redis_status, chroma_status = await asyncio.gather(
        _check_db(), _check_redis(), _check_chroma()
    )

    services = {
        "database": db_status,
        "redis": redis_status,
        "chromadb": chroma_status,
    }
    all_ok = all(s.ok for s in services.values())
    any_ok = any(s.ok for s in services.values())

    return HealthResponse(
        status="healthy" if all_ok else ("degraded" if any_ok else "unhealthy"),
        version=settings.APP_VERSION,
        services=services,
    )
