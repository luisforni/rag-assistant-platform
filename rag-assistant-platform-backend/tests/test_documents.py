"""Tests for document upload and management endpoints."""
import io
import pytest
from httpx import AsyncClient
from unittest.mock import patch, MagicMock

from tests.conftest import create_test_user, get_token


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_list_documents_empty(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)
    resp = await client.get("/api/v1/documents/", headers=_auth(token))
    assert resp.status_code == 200
    data = resp.json()
    assert data["items"] == []
    assert data["total"] == 0
    assert data["skip"] == 0


@pytest.mark.asyncio
async def test_upload_document_success(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        resp = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("test.txt", io.BytesIO(b"Hello world content"), "text/plain")},
        )

    assert resp.status_code == 202
    data = resp.json()
    assert data["filename"] == "test.txt"
    assert data["status"] == "pending"
    assert data["size_bytes"] == len(b"Hello world content")


@pytest.mark.asyncio
async def test_upload_disallowed_extension(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    resp = await client.post(
        "/api/v1/documents/upload",
        headers=_auth(token),
        files={"file": ("malware.exe", io.BytesIO(b"data"), "application/octet-stream")},
    )
    assert resp.status_code == 415


@pytest.mark.asyncio
async def test_upload_file_too_large(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.documents.settings") as mock_settings:
        mock_settings.ALLOWED_EXTENSIONS = ["txt"]
        mock_settings.MAX_UPLOAD_SIZE_MB = 0

        resp = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("big.txt", io.BytesIO(b"x" * 10), "text/plain")},
        )
    assert resp.status_code == 413


@pytest.mark.asyncio
async def test_get_document_status(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("doc.txt", io.BytesIO(b"Content"), "text/plain")},
        )
    doc_id = upload.json()["id"]

    resp = await client.get(f"/api/v1/documents/{doc_id}", headers=_auth(token))
    assert resp.status_code == 200
    assert resp.json()["id"] == doc_id


@pytest.mark.asyncio
async def test_get_document_not_found(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)
    resp = await client.get(
        "/api/v1/documents/00000000-0000-0000-0000-000000000000",
        headers=_auth(token),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_delete_document(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.documents.process_document") as mock_task, \
         patch("app.api.routes.documents.delete_document_vectors") as mock_del:
        mock_task.apply_async = MagicMock()
        mock_del.delay = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("rm.txt", io.BytesIO(b"bye"), "text/plain")},
        )
        doc_id = upload.json()["id"]

        resp = await client.delete(f"/api/v1/documents/{doc_id}", headers=_auth(token))
    assert resp.status_code == 204

    resp = await client.get(f"/api/v1/documents/{doc_id}", headers=_auth(token))
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_delete_document_other_user(client: AsyncClient):
    """User A cannot delete User B's document."""
    await create_test_user(client, email="a@test.com")
    await create_test_user(client, email="b@test.com")
    token_a = await get_token(client, email="a@test.com")
    token_b = await get_token(client, email="b@test.com")

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token_a),
            files={"file": ("private.txt", io.BytesIO(b"secret"), "text/plain")},
        )
    doc_id = upload.json()["id"]

    resp = await client.delete(f"/api/v1/documents/{doc_id}", headers=_auth(token_b))
    assert resp.status_code == 404


# ── Download endpoint ──────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_download_document_success(client: AsyncClient):
    """Uploading a file and then downloading it should return 200 with content."""
    await create_test_user(client)
    token = await get_token(client)
    content = b"Hello download world"

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("sample.txt", io.BytesIO(content), "text/plain")},
        )
    assert upload.status_code == 202
    doc_id = upload.json()["id"]

    resp = await client.get(f"/api/v1/documents/{doc_id}/download", headers=_auth(token))
    assert resp.status_code == 200
    assert resp.content == content


@pytest.mark.asyncio
async def test_download_document_not_found(client: AsyncClient):
    """Downloading a non-existent document returns 404."""
    await create_test_user(client)
    token = await get_token(client)

    resp = await client.get(
        "/api/v1/documents/00000000-0000-0000-0000-000000000000/download",
        headers=_auth(token),
    )
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_download_document_file_missing_on_disk(client: AsyncClient):
    """If the file was deleted from disk after upload, download returns 410."""
    from pathlib import Path
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token),
            files={"file": ("gone.txt", io.BytesIO(b"temp"), "text/plain")},
        )
    doc_id = upload.json()["id"]

    disk_path = Path("/tmp/rag_uploads") / f"{doc_id}.txt"
    disk_path.unlink(missing_ok=True)

    resp = await client.get(f"/api/v1/documents/{doc_id}/download", headers=_auth(token))
    assert resp.status_code == 410


@pytest.mark.asyncio
async def test_download_document_other_user_denied(client: AsyncClient):
    """User B cannot download a document owned by User A."""
    await create_test_user(client, email="owner@test.com")
    await create_test_user(client, email="other@test.com")
    token_owner = await get_token(client, email="owner@test.com")
    token_other = await get_token(client, email="other@test.com")

    with patch("app.api.routes.documents.process_document") as mock_task:
        mock_task.apply_async = MagicMock()
        upload = await client.post(
            "/api/v1/documents/upload",
            headers=_auth(token_owner),
            files={"file": ("confidential.txt", io.BytesIO(b"secret data"), "text/plain")},
        )
    doc_id = upload.json()["id"]

    resp = await client.get(f"/api/v1/documents/{doc_id}/download", headers=_auth(token_other))
    assert resp.status_code == 404
