"""Application-level Prometheus metrics.

All metrics are module-level singletons — import them directly wherever you
need to observe a value::

    from app.core.metrics import RAG_RETRIEVAL_DURATION, DOCUMENT_PROCESSING_TOTAL

    with RAG_RETRIEVAL_DURATION.labels(org_id=org_id).time():
        chunks = collection.query(...)

HTTP request metrics (rate, latency, status codes) are handled automatically
by ``prometheus-fastapi-instrumentator`` and need no manual instrumentation.
"""
from prometheus_client import Counter, Gauge, Histogram

# ---------------------------------------------------------------------------
# RAG retrieval
# ---------------------------------------------------------------------------

RAG_RETRIEVAL_DURATION = Histogram(
    "rag_retrieval_duration_seconds",
    "Latency of ChromaDB vector search + optional cross-encoder reranking",
    labelnames=["org_id"],
    buckets=[0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0],
)

RAG_CHUNKS_RETRIEVED = Histogram(
    "rag_chunks_retrieved",
    "Number of chunks returned to the LLM after retrieval (post-reranking)",
    labelnames=["org_id"],
    buckets=[0, 1, 2, 3, 5, 10, 20],
)

# ---------------------------------------------------------------------------
# LLM calls
# ---------------------------------------------------------------------------

LLM_REQUEST_DURATION = Histogram(
    "llm_request_duration_seconds",
    "Wall-clock time of OpenAI chat completion calls",
    labelnames=["model", "stream"],
    buckets=[0.5, 1.0, 2.5, 5.0, 10.0, 20.0, 45.0, 90.0],
)

LLM_REQUESTS_TOTAL = Counter(
    "llm_requests_total",
    "Total LLM API requests",
    labelnames=["model", "status"],   # status: success | error
)

LLM_TOKENS_ESTIMATED = Histogram(
    "llm_context_chunks_used",
    "Number of RAG context chunks injected into each LLM prompt",
    buckets=[0, 1, 2, 3, 5, 10],
)

ACTIVE_SSE_STREAMS = Gauge(
    "active_sse_streams",
    "Number of currently open Server-Sent Events streaming connections",
)

# ---------------------------------------------------------------------------
# Document processing  (Celery worker)
# ---------------------------------------------------------------------------

DOCUMENT_PROCESSING_TOTAL = Counter(
    "document_processing_total",
    "Documents processed by the Celery worker",
    labelnames=["status"],   # ready | failed | retry
)

DOCUMENT_PROCESSING_DURATION = Histogram(
    "document_processing_duration_seconds",
    "End-to-end time to extract, chunk, embed and index a document",
    buckets=[1, 5, 10, 30, 60, 120, 300, 600],
)

DOCUMENT_CHUNKS_INDEXED = Histogram(
    "document_chunks_indexed",
    "Chunks produced per document during indexing",
    buckets=[1, 5, 10, 25, 50, 100, 250, 500, 1000],
)
