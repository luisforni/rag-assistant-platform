"""Tests for authentication endpoints."""
import pytest
from httpx import AsyncClient

from tests.conftest import create_test_user, get_token


@pytest.mark.asyncio
async def test_register_success(client: AsyncClient):
    resp = await client.post("/api/v1/auth/register", json={
        "email": "new@example.com",
        "full_name": "New User",
        "password": "SecurePass123!",
    })
    assert resp.status_code == 201
    data = resp.json()
    assert data["email"] == "new@example.com"
    assert "id" in data


@pytest.mark.asyncio
async def test_register_duplicate_email(client: AsyncClient):
    payload = {"email": "dup@example.com", "full_name": "A", "password": "SecurePass123!"}
    await client.post("/api/v1/auth/register", json=payload)
    resp = await client.post("/api/v1/auth/register", json=payload)
    assert resp.status_code == 400
    assert "already registered" in resp.json()["detail"]


@pytest.mark.asyncio
async def test_register_weak_password(client: AsyncClient):
    resp = await client.post("/api/v1/auth/register", json={
        "email": "weak@example.com",
        "full_name": "Weak",
        "password": "weak",
    })
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_login_success(client: AsyncClient):
    await create_test_user(client)
    resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "user@test.com", "password": "Secret123"},
    )
    assert resp.status_code == 200
    assert "access_token" in resp.json()
    assert resp.json()["token_type"] == "bearer"


@pytest.mark.asyncio
async def test_login_wrong_password(client: AsyncClient):
    await create_test_user(client)
    resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "user@test.com", "password": "wrong"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_login_unknown_user(client: AsyncClient):
    resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "nobody@example.com", "password": "Secret123"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_me_returns_current_user(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)
    resp = await client.get(
        "/api/v1/auth/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["email"] == "user@test.com"
    assert data["is_active"] is True


@pytest.mark.asyncio
async def test_me_unauthenticated(client: AsyncClient):
    resp = await client.get("/api/v1/auth/me")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_login_returns_refresh_token(client: AsyncClient):
    """Login must return both access and refresh tokens."""
    await create_test_user(client)
    resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "user@test.com", "password": "Secret123"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "refresh_token" in data
    assert data["token_type"] == "bearer"


@pytest.mark.asyncio
async def test_refresh_token_exchange(client: AsyncClient):
    """A valid refresh token yields a new access + refresh token pair."""
    await create_test_user(client)
    login_resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "user@test.com", "password": "Secret123"},
    )
    refresh_token = login_resp.json()["refresh_token"]

    resp = await client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert resp.status_code == 200
    data = resp.json()
    assert "access_token" in data
    assert "refresh_token" in data


@pytest.mark.asyncio
async def test_refresh_with_access_token_fails(client: AsyncClient):
    """Access tokens must NOT be accepted on the /refresh endpoint."""
    await create_test_user(client)
    login_resp = await client.post(
        "/api/v1/auth/token",
        data={"username": "user@test.com", "password": "Secret123"},
    )
    access_token = login_resp.json()["access_token"]

    resp = await client.post("/api/v1/auth/refresh", json={"refresh_token": access_token})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_refresh_with_garbage_token(client: AsyncClient):
    resp = await client.post("/api/v1/auth/refresh", json={"refresh_token": "not-a-token"})
    assert resp.status_code == 401

