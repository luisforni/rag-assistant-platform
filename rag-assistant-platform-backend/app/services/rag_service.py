"""RAG service: chunking, vector storage (Chroma) and retrieval."""
import uuid
from pathlib import Path
from typing import Iterator

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import settings
from app.services.embedding_service import EmbeddingService, get_embedding_service

CHUNK_SIZE = 512          # characters
CHUNK_OVERLAP = 64        # characters


def _chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    """Split text into overlapping chunks."""
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunks.append(text[start:end])
        if end == len(text):
            break
        start += size - overlap
    return chunks


def _extract_text(file_path: Path, mime_type: str) -> str:
    """Extract plain text from various file formats."""
    if mime_type == "application/pdf":
        import pdfplumber
        with pdfplumber.open(file_path) as pdf:
            return "\n".join(page.extract_text() or "" for page in pdf.pages)

    if mime_type in (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ):
        from docx import Document as DocxDocument
        doc = DocxDocument(str(file_path))
        return "\n".join(p.text for p in doc.paragraphs)

    # txt / markdown / plain
    return file_path.read_text(encoding="utf-8", errors="replace")


class RAGService:
    def __init__(self, embedding_svc: EmbeddingService | None = None):
        self._embedder = embedding_svc or get_embedding_service()
        self._client = chromadb.HttpClient(
            host=settings.CHROMA_HOST,
            port=settings.CHROMA_PORT,
            settings=ChromaSettings(anonymized_telemetry=False),
        )
        self._collection = self._client.get_or_create_collection(
            name=settings.CHROMA_COLLECTION,
            metadata={"hnsw:space": "cosine"},
        )

    # ------------------------------------------------------------------
    # Indexing
    # ------------------------------------------------------------------

    def index_document(self, doc_id: str, file_path: Path, mime_type: str) -> int:
        """Chunk, embed and store a document. Returns number of chunks."""
        text = _extract_text(file_path, mime_type)
        chunks = _chunk_text(text)
        if not chunks:
            return 0

        embeddings = self._embedder.embed_texts(chunks)
        ids = [f"{doc_id}::{i}" for i in range(len(chunks))]
        metadatas = [{"doc_id": doc_id, "chunk_index": i} for i in range(len(chunks))]

        self._collection.upsert(
            ids=ids,
            embeddings=embeddings,
            documents=chunks,
            metadatas=metadatas,
        )
        return len(chunks)

    def delete_document(self, doc_id: str) -> None:
        """Remove all chunks belonging to a document from the vector store."""
        results = self._collection.get(where={"doc_id": doc_id})
        if results["ids"]:
            self._collection.delete(ids=results["ids"])

    # ------------------------------------------------------------------
    # Retrieval
    # ------------------------------------------------------------------

    def retrieve(self, query: str, n_results: int = settings.MAX_CONTEXT_CHUNKS) -> list[str]:
        """Return the top-k most relevant text chunks for a query."""
        query_embedding = self._embedder.embed_query(query)
        results = self._collection.query(
            query_embeddings=[query_embedding],
            n_results=n_results,
            include=["documents"],
        )
        return results["documents"][0] if results["documents"] else []
