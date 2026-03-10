"""Tests for RAG retrieval pipeline."""
import pytest

from app.services.rag_service import _chunk_text


def test_chunk_text_basic():
    text = "A" * 1000
    chunks = _chunk_text(text, size=200, overlap=20)
    assert len(chunks) > 1
    # Each chunk should be at most 200 chars
    assert all(len(c) <= 200 for c in chunks)


def test_chunk_text_overlap():
    text = "ABCDEFGHIJ" * 100   # 1000 chars
    chunks = _chunk_text(text, size=100, overlap=20)
    # Consecutive chunks share overlap characters
    assert chunks[0][-20:] == chunks[1][:20]


def test_chunk_text_short_document():
    short = "Hello world"
    chunks = _chunk_text(short, size=512, overlap=64)
    assert chunks == [short]
