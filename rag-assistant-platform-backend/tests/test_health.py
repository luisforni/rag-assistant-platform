"""Tests for the /health endpoint."""
import pytest
from httpx import AsyncClient
from unittest.mock import AsyncMock, patch

from app.api.routes.health import ServiceStatus


def _ok(latency: float = 1.5) -> ServiceStatus:
    return ServiceStatus(ok=True, latency_ms=latency)


def _fail(msg: str = "connection refused") -> ServiceStatus:
    return ServiceStatus(ok=False, error=msg)


def _patch_all(db=None, redis=None, chroma=None):
    """Context-manager helper that patches all three health checkers."""
    return (
        patch("app.api.routes.health._check_db", new=AsyncMock(return_value=db or _ok())),
        patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=redis or _ok())),
        patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=chroma or _ok())),
    )


@pytest.mark.asyncio
async def test_health_all_ok(client: AsyncClient):
    """All services up → status is 'healthy'."""
    with patch("app.api.routes.health._check_db", new=AsyncMock(return_value=_ok())), \
         patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=_ok())), \
         patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=_ok())):
        resp = await client.get("/health")

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "healthy"
    assert data["services"]["database"]["ok"] is True
    assert data["services"]["redis"]["ok"] is True
    assert data["services"]["chromadb"]["ok"] is True


@pytest.mark.asyncio
async def test_health_one_service_down(client: AsyncClient):
    """One service down → status is 'degraded'."""
    with patch("app.api.routes.health._check_db", new=AsyncMock(return_value=_ok())), \
         patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=_fail("timeout"))), \
         patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=_ok())):
        resp = await client.get("/health")

    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "degraded"
    assert data["services"]["redis"]["ok"] is False
    assert data["services"]["redis"]["error"] == "timeout"


@pytest.mark.asyncio
async def test_health_all_services_down(client: AsyncClient):
    """All services down → status is 'unhealthy'."""
    with patch("app.api.routes.health._check_db", new=AsyncMock(return_value=_fail())), \
         patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=_fail())), \
         patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=_fail())):
        resp = await client.get("/health")

    assert resp.status_code == 200
    assert resp.json()["status"] == "unhealthy"


@pytest.mark.asyncio
async def test_health_returns_version(client: AsyncClient):
    """Response includes the application version string."""
    with patch("app.api.routes.health._check_db", new=AsyncMock(return_value=_ok())), \
         patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=_ok())), \
         patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=_ok())):
        resp = await client.get("/health")

    data = resp.json()
    assert "version" in data
    assert isinstance(data["version"], str)
    assert len(data["version"]) > 0


@pytest.mark.asyncio
async def test_health_latency_reported(client: AsyncClient):
    """Healthy services report a latency_ms value."""
    with patch("app.api.routes.health._check_db", new=AsyncMock(return_value=_ok(3.14))), \
         patch("app.api.routes.health._check_redis", new=AsyncMock(return_value=_ok(1.0))), \
         patch("app.api.routes.health._check_chroma", new=AsyncMock(return_value=_ok(2.0))):
        resp = await client.get("/health")

    data = resp.json()
    assert data["services"]["database"]["latency_ms"] == 3.14
    assert data["services"]["redis"]["latency_ms"] == 1.0
