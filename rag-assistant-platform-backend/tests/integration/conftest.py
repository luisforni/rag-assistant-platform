"""
Integration test fixtures for ChromaDB.

Uses chromadb.EphemeralClient() — a fully-functional in-memory ChromaDB
instance — so no running server is required.  The embedding service is
replaced with a deterministic stub that returns reproducible 384-dim
vectors, keeping tests fast while still exercising real ChromaDB code paths.
"""
import hashlib
import math
from pathlib import Path

import chromadb
import pytest

from app.services.rag_service import RAGService


# ---------------------------------------------------------------------------
# Deterministic stub embedder (no model download, no GPU required)
# ---------------------------------------------------------------------------

EMBEDDING_DIM = 384  # matches all-MiniLM-L6-v2


class _StubEmbedder:
    """
    Produces deterministic unit-length vectors derived from the SHA-256 hash
    of the input text.  Vectors for semantically similar texts are NOT close
    (there is no real semantics), but all ChromaDB mechanics — upsert, query,
    metadata filtering, deletion — still work correctly.
    """

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self._hash_vector(t) for t in texts]

    def embed_query(self, query: str) -> list[float]:
        return self._hash_vector(query)

    @staticmethod
    def _hash_vector(text: str) -> list[float]:
        digest = hashlib.sha256(text.encode()).digest()
        # Tile the 32-byte digest to fill EMBEDDING_DIM floats.
        raw = []
        seed = digest
        while len(raw) < EMBEDDING_DIM:
            seed = hashlib.sha256(seed).digest()
            raw.extend(seed)
        floats = [b / 255.0 - 0.5 for b in raw[:EMBEDDING_DIM]]
        # Normalise to unit length (mimics normalize_embeddings=True)
        norm = math.sqrt(sum(x * x for x in floats)) or 1.0
        return [x / norm for x in floats]


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def chroma_client():
    """Fresh in-memory ChromaDB client for each test."""
    client = chromadb.EphemeralClient()
    yield client
    # EphemeralClient holds state in-process; garbage collection is enough,
    # but explicitly resetting makes isolation obvious.
    for col in client.list_collections():
        client.delete_collection(col.name)


@pytest.fixture()
def rag_service(chroma_client):
    """
    RAGService wired to an ephemeral ChromaDB collection and a stub embedder.
    Reranking is disabled so tests don't download the cross-encoder model.
    """
    svc = RAGService.__new__(RAGService)
    svc._embedder = _StubEmbedder()
    svc._reranker = None  # disable reranking for integration tests
    svc._client = chroma_client
    svc._collection = chroma_client.get_or_create_collection(
        name="test_rag",
        metadata={"hnsw:space": "cosine"},
    )
    return svc


@pytest.fixture()
def sample_txt(tmp_path: Path) -> Path:
    """Write a plain-text file that the RAGService can index."""
    p = tmp_path / "sample.txt"
    p.write_text(
        "The quick brown fox jumps over the lazy dog. "
        "Artificial intelligence is transforming enterprise software. "
        "ChromaDB is a vector database used for semantic search. "
        "FastAPI is a modern, high-performance web framework for Python.",
        encoding="utf-8",
    )
    return p


@pytest.fixture()
def sample_pdf(tmp_path: Path) -> Path:
    """Minimal valid single-page PDF for upload smoke-tests."""
    pdf_content = (
        b"%PDF-1.4\n"
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]\n"
        b"   /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n"
        b"4 0 obj\n<< /Length 44 >>\nstream\n"
        b"BT /F1 12 Tf 100 700 Td (Integration test PDF.) Tj ET\n"
        b"endstream\nendobj\n"
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"
        b"xref\n0 6\n0000000000 65535 f \n"
        b"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n0\n%%EOF\n"
    )
    p = tmp_path / "sample.pdf"
    p.write_bytes(pdf_content)
    return p
