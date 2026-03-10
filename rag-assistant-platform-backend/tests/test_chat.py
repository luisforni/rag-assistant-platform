"""Tests for chat endpoint and RAG chunking pipeline."""
import pytest
from httpx import AsyncClient
from unittest.mock import AsyncMock, patch

from app.services.rag_service import _chunk_text
from tests.conftest import create_test_user, get_token


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Unit tests – chunking (no I/O)
# ---------------------------------------------------------------------------

def test_chunk_text_basic():
    text = "A" * 1000
    chunks = _chunk_text(text, size=200, overlap=20)
    assert len(chunks) > 1
    assert all(len(c) <= 200 for c in chunks)


def test_chunk_text_overlap():
    text = "ABCDEFGHIJ" * 100  # 1000 chars
    chunks = _chunk_text(text, size=100, overlap=20)
    assert chunks[0][-20:] == chunks[1][:20]


def test_chunk_text_short_document():
    short = "Hello world"
    chunks = _chunk_text(short, size=512, overlap=64)
    assert chunks == [short]


def test_chunk_text_exact_size():
    text = "X" * 100
    chunks = _chunk_text(text, size=100, overlap=10)
    assert len(chunks) == 1
    assert chunks[0] == text


# ---------------------------------------------------------------------------
# Integration tests – chat endpoint (LLM + RAG mocked)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_chat_requires_auth(client: AsyncClient):
    resp = await client.post("/api/v1/chat/", json={"question": "hello"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_chat_returns_answer(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    mock_answer = "The capital of France is Paris."

    with patch("app.api.routes.chat._get_llm_service") as mock_factory:
        mock_svc = AsyncMock()
        mock_svc.chat_with_sources = AsyncMock(return_value=(mock_answer, 3))
        mock_factory.return_value = mock_svc

        resp = await client.post(
            "/api/v1/chat/",
            headers=_auth(token),
            json={"question": "What is the capital of France?"},
        )

    assert resp.status_code == 200
    data = resp.json()
    assert data["answer"] == mock_answer
    assert data["sources_count"] == 3


@pytest.mark.asyncio
async def test_chat_with_history(client: AsyncClient):
    await create_test_user(client)
    token = await get_token(client)

    with patch("app.api.routes.chat._get_llm_service") as mock_factory:
        mock_svc = AsyncMock()
        mock_svc.chat_with_sources = AsyncMock(return_value=("Answer", 0))
        mock_factory.return_value = mock_svc

        resp = await client.post(
            "/api/v1/chat/",
            headers=_auth(token),
            json={
                "question": "Follow-up",
                "history": [
                    {"role": "user", "content": "Context question"},
                    {"role": "assistant", "content": "Context answer"},
                ],
            },
        )

    assert resp.status_code == 200
