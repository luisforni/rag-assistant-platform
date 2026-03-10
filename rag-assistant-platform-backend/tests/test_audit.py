"""Tests for the GET /api/v1/audit-logs/ endpoint."""
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

from app.models.audit_log import AuditLog
from app.models.user import User
from tests.conftest import create_test_user, get_token


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_audit_log_requires_auth(client: AsyncClient):
    """Unauthenticated request returns 401."""
    resp = await client.get("/api/v1/audit-logs/")
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_audit_log_response_shape(client: AsyncClient):
    """Response follows the AuditLogPage schema."""
    await create_test_user(client)
    token = await get_token(client)

    resp = await client.get("/api/v1/audit-logs/", headers=_auth(token))
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data
    assert "total" in data
    assert "skip" in data
    assert "limit" in data
    assert isinstance(data["items"], list)


@pytest.mark.asyncio
async def test_audit_log_records_login_action(client: AsyncClient):
    """The login action is recorded and visible to the user."""
    await create_test_user(client)
    token = await get_token(client)

    resp = await client.get("/api/v1/audit-logs/", headers=_auth(token))
    assert resp.status_code == 200
    actions = [item["action"] for item in resp.json()["items"]]
    assert "auth.login" in actions


@pytest.mark.asyncio
async def test_audit_log_pagination_skip_limit(client: AsyncClient, db_session):
    """skip and limit query params return correctly-sized pages."""
    await create_test_user(client)
    token = await get_token(client)

    # Fetch the user to get their id
    result = await db_session.execute(select(User).where(User.email == "user@test.com"))
    user = result.scalar_one()

    # Insert 5 additional entries
    for i in range(5):
        db_session.add(AuditLog(
            user_id=user.id,
            action=f"test.event.{i}",
            resource_type="test",
        ))
    await db_session.commit()

    resp = await client.get("/api/v1/audit-logs/?limit=3&skip=0", headers=_auth(token))
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["items"]) == 3
    assert data["limit"] == 3
    assert data["total"] >= 5  # at least our 5 + the login entry


@pytest.mark.asyncio
async def test_audit_log_skip_offsets_results(client: AsyncClient, db_session):
    """skip moves the window forward in the result set."""
    await create_test_user(client)
    token = await get_token(client)

    result = await db_session.execute(select(User).where(User.email == "user@test.com"))
    user = result.scalar_one()

    for i in range(4):
        db_session.add(AuditLog(user_id=user.id, action=f"seq.event.{i}"))
    await db_session.commit()

    page1 = (await client.get("/api/v1/audit-logs/?limit=2&skip=0", headers=_auth(token))).json()
    page2 = (await client.get("/api/v1/audit-logs/?limit=2&skip=2", headers=_auth(token))).json()

    ids_p1 = {item["id"] for item in page1["items"]}
    ids_p2 = {item["id"] for item in page2["items"]}
    assert ids_p1.isdisjoint(ids_p2), "Pages should not overlap"


@pytest.mark.asyncio
async def test_audit_log_filter_by_action_prefix(client: AsyncClient, db_session):
    """action= filter returns only entries whose action starts with the prefix."""
    await create_test_user(client)
    token = await get_token(client)

    result = await db_session.execute(select(User).where(User.email == "user@test.com"))
    user = result.scalar_one()

    db_session.add(AuditLog(user_id=user.id, action="document.upload", resource_type="document"))
    db_session.add(AuditLog(user_id=user.id, action="document.delete", resource_type="document"))
    db_session.add(AuditLog(user_id=user.id, action="other.event"))
    await db_session.commit()

    resp = await client.get("/api/v1/audit-logs/?action=document", headers=_auth(token))
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) >= 2
    assert all(item["action"].startswith("document") for item in items)


@pytest.mark.asyncio
async def test_audit_log_user_sees_only_own_entries(client: AsyncClient, db_session):
    """A regular user cannot see another user's audit log entries."""
    await create_test_user(client, email="alice@test.com")
    await create_test_user(client, email="bob@test.com")
    token_alice = await get_token(client, email="alice@test.com")
    token_bob = await get_token(client, email="bob@test.com")

    resp_alice = await client.get("/api/v1/audit-logs/", headers=_auth(token_alice))
    resp_bob = await client.get("/api/v1/audit-logs/", headers=_auth(token_bob))

    assert resp_alice.status_code == 200
    assert resp_bob.status_code == 200

    ids_alice = {item["id"] for item in resp_alice.json()["items"]}
    ids_bob = {item["id"] for item in resp_bob.json()["items"]}
    # Each user sees only their own entries — no overlap
    assert ids_alice.isdisjoint(ids_bob)


@pytest.mark.asyncio
async def test_superuser_sees_all_audit_logs(client: AsyncClient, db_session):
    """A superuser can query audit log entries from all users."""
    await create_test_user(client, email="admin@test.com")
    await create_test_user(client, email="regular@test.com")

    # Promote admin to superuser
    await db_session.execute(
        update(User).where(User.email == "admin@test.com").values(is_superuser=True)
    )
    await db_session.commit()

    # Both users log in (each login creates an audit entry)
    await get_token(client, email="regular@test.com")
    admin_token = await get_token(client, email="admin@test.com")

    resp = await client.get("/api/v1/audit-logs/", headers=_auth(admin_token))
    assert resp.status_code == 200
    data = resp.json()

    user_ids = {item["user_id"] for item in data["items"] if item["user_id"]}
    # Admin sees log entries belonging to at least two distinct users
    assert len(user_ids) >= 2
