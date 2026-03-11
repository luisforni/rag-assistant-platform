"""RAG service: chunking, vector storage (Chroma) and retrieval."""
import re
import time
from pathlib import Path

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import settings
from app.core.metrics import RAG_CHUNKS_RETRIEVED, RAG_RETRIEVAL_DURATION
from app.services.embedding_service import EmbeddingService, get_embedding_service
from app.services.rerank_service import RerankService, get_rerank_service

# ---------------------------------------------------------------------------
# Sentence splitter (no external NLP dependency required)
# ---------------------------------------------------------------------------
# Splits on sentence-ending punctuation followed by whitespace and an uppercase
# letter or end-of-string, while avoiding false positives on common
# abbreviations (Mr., Dr., U.S., numbers like 3.14, etc.).
_SENT_RE = re.compile(
    r"(?<![A-Z][a-z])"      # not preceded by title-case abbrev (Dr, Mr …)
    r"(?<!\b[A-Z])"         # not preceded by single uppercase letter (U.S)
    r"(?<!\d)"              # not preceded by a digit (3.14)
    r"[.!?]+"               # one or more sentence-ending punctuation chars
    r"(?=[\s]+[A-Z\"'\(]|$)"  # followed by whitespace+upper or end-of-str
)


def _split_sentences(text: str) -> list[str]:
    """Split a paragraph into individual sentences."""
    parts: list[str] = []
    prev = 0
    for m in _SENT_RE.finditer(text):
        end = m.end()
        sent = text[prev:end].strip()
        if sent:
            parts.append(sent)
        prev = end
    tail = text[prev:].strip()
    if tail:
        parts.append(tail)
    return parts or [text.strip()] if text.strip() else []


# ---------------------------------------------------------------------------
# Semantic chunker (paragraph → sentence aware)
# ---------------------------------------------------------------------------

def _chunk_semantic(
    text: str,
    max_chars: int = 1000,
    overlap_sentences: int = 1,
) -> list[str]:
    """Split *text* into semantically coherent chunks.

    Strategy
    --------
    1. Split the document into paragraphs (one or more blank lines).
    2. Within each paragraph, split into sentences using a regex heuristic.
    3. Greedily merge consecutive sentences into a chunk as long as the
       accumulated length stays below *max_chars*.
    4. When a chunk boundary is reached, carry the last *overlap_sentences*
       sentences forward into the next chunk so context is not lost.

    Very long single sentences (> max_chars) are kept as their own chunk
    rather than being silently truncated.
    """
    # Collect all sentences, tagging each with the paragraph index so we can
    # insert a paragraph break between chunks when they span different paras.
    all_sentences: list[str] = []
    for para in re.split(r"\n{2,}", text):
        para = para.strip()
        if not para:
            continue
        sents = _split_sentences(para)
        all_sentences.extend(sents)

    if not all_sentences:
        return []

    chunks: list[str] = []
    window: list[str] = []   # sentences accumulating in the current chunk
    window_len = 0

    for sent in all_sentences:
        # A single oversized sentence becomes its own chunk.
        if not window and len(sent) > max_chars:
            chunks.append(sent)
            continue

        if window_len + len(sent) + (1 if window else 0) > max_chars and window:
            # Flush current window.
            chunks.append(" ".join(window))
            # Keep last *overlap_sentences* sentences as prefix for next chunk.
            window = window[-overlap_sentences:] if overlap_sentences else []
            window_len = sum(len(s) for s in window) + max(0, len(window) - 1)

        window.append(sent)
        window_len += len(sent) + (1 if len(window) > 1 else 0)

    if window:
        chunks.append(" ".join(window))

    return [c for c in chunks if c.strip()]


# ---------------------------------------------------------------------------
# Legacy character-based chunker (kept as fallback)
# ---------------------------------------------------------------------------

def _chunk_character(
    text: str,
    size: int = 512,
    overlap: int = 64,
) -> list[str]:
    """Simple fixed-size character chunking with overlap."""
    chunks: list[str] = []
    start = 0
    while start < len(text):
        end = min(start + size, len(text))
        chunks.append(text[start:end])
        if end == len(text):
            break
        start += size - overlap
    return chunks


def _chunk_text(text: str) -> list[str]:
    """Entry point: dispatch to the configured chunking strategy."""
    if settings.CHUNK_STRATEGY == "semantic":
        return _chunk_semantic(
            text,
            max_chars=settings.CHUNK_MAX_CHARS,
            overlap_sentences=settings.CHUNK_OVERLAP_SENTENCES,
        )
    return _chunk_character(
        text,
        size=settings.CHUNK_SIZE,
        overlap=settings.CHUNK_OVERLAP,
    )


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
    def __init__(
        self,
        embedding_svc: EmbeddingService | None = None,
        rerank_svc: RerankService | None = None,
    ):
        self._embedder = embedding_svc or get_embedding_service()
        self._reranker = rerank_svc or (get_rerank_service() if settings.RERANK_ENABLED else None)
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

    def index_document(self, doc_id: str, file_path: Path, mime_type: str, org_id: str) -> int:
        """Chunk, embed and store a document. Returns number of chunks."""
        text = _extract_text(file_path, mime_type)
        chunks = _chunk_text(text)
        if not chunks:
            return 0

        embeddings = self._embedder.embed_texts(chunks)
        ids = [f"{doc_id}::{i}" for i in range(len(chunks))]
        metadatas = [
            {"doc_id": doc_id, "chunk_index": i, "org_id": org_id}
            for i in range(len(chunks))
        ]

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

    def retrieve(
        self,
        query: str,
        org_id: str,
        n_results: int = settings.MAX_CONTEXT_CHUNKS,
    ) -> list[str]:
        """Return the top-k most relevant text chunks for a query, scoped to org.

        When reranking is enabled the vector store returns
        ``n_results * RERANK_FETCH_K_FACTOR`` candidates, which are then
        re-scored with a cross-encoder and trimmed to ``n_results``.
        This two-stage strategy (retrieve-then-rerank) consistently
        outperforms pure cosine similarity on answer quality.
        """
        fetch_k = (
            n_results * settings.RERANK_FETCH_K_FACTOR
            if self._reranker is not None
            else n_results
        )

        # ChromaDB raises when fetch_k exceeds the number of stored items, so
        # we cap it at the collection count to avoid runtime errors.
        try:
            collection_count: int = self._collection.count()
        except Exception:
            collection_count = fetch_k
        fetch_k = min(fetch_k, max(collection_count, 1))

        _t0 = time.perf_counter()
        try:
            query_embedding = self._embedder.embed_query(query)
            results = self._collection.query(
                query_embeddings=[query_embedding],
                n_results=fetch_k,
                where={"org_id": org_id},
                include=["documents"],
            )
            candidates: list[str] = results["documents"][0] if results["documents"] else []

            if self._reranker is not None and len(candidates) > 1:
                final = self._reranker.rerank(query, candidates, top_k=n_results)
            else:
                final = candidates[:n_results]
        finally:
            RAG_RETRIEVAL_DURATION.labels(org_id=org_id).observe(time.perf_counter() - _t0)

        RAG_CHUNKS_RETRIEVED.labels(org_id=org_id).observe(len(final))
        return final
