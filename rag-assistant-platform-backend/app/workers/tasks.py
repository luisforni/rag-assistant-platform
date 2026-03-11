"""Celery tasks for async document processing."""
import asyncio
import logging
import time
from pathlib import Path

from sqlalchemy import create_engine, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.metrics import (
    DOCUMENT_CHUNKS_INDEXED,
    DOCUMENT_PROCESSING_DURATION,
    DOCUMENT_PROCESSING_TOTAL,
)
from app.models.document import Document, DocumentStatus
from app.services.rag_service import RAGService
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)

# Sync engine for Celery workers (no async)
_engine = create_engine(
    settings.DATABASE_URL.replace("+asyncpg", "+psycopg2"),
    pool_pre_ping=True,
)


def _update_doc_status(
    session: Session,
    doc_id: str,
    status: DocumentStatus,
    chunk_count: int = 0,
    error: str | None = None,
) -> None:
    session.execute(
        update(Document)
        .where(Document.id == doc_id)
        .values(status=status, chunk_count=chunk_count, error_message=error)
    )
    session.commit()


@celery_app.task(bind=True, max_retries=3, default_retry_delay=10, name="process_document")
def process_document(self, doc_id: str, file_path: str, mime_type: str, org_id: str) -> dict:
    """
    Celery task: extract text from an uploaded file, chunk it,
    generate embeddings and index into Chroma.
    """
    path = Path(file_path)
    rag = RAGService()

    _t0 = time.perf_counter()
    with Session(_engine) as session:
        try:
            _update_doc_status(session, doc_id, DocumentStatus.PROCESSING)

            if not path.exists():
                raise FileNotFoundError(f"File not found: {file_path}")

            chunk_count = rag.index_document(doc_id, path, mime_type, org_id=org_id)
            _update_doc_status(session, doc_id, DocumentStatus.READY, chunk_count=chunk_count)
            DOCUMENT_PROCESSING_TOTAL.labels(status="ready").inc()
            DOCUMENT_CHUNKS_INDEXED.observe(chunk_count)
            DOCUMENT_PROCESSING_DURATION.observe(time.perf_counter() - _t0)
            logger.info("Document %s indexed with %d chunks", doc_id, chunk_count)
            return {"doc_id": doc_id, "chunks": chunk_count, "status": "ready"}

        except Exception as exc:
            logger.exception("Error processing document %s", doc_id)
            _update_doc_status(session, doc_id, DocumentStatus.FAILED, error=str(exc))
            DOCUMENT_PROCESSING_TOTAL.labels(status="failed").inc()
            DOCUMENT_PROCESSING_DURATION.observe(time.perf_counter() - _t0)
            raise self.retry(exc=exc)


@celery_app.task(name="delete_document_vectors")
def delete_document_vectors(doc_id: str) -> None:
    """Remove all vector embeddings for a deleted document."""
    rag = RAGService()
    rag.delete_document(doc_id)
    logger.info("Deleted vectors for document %s", doc_id)
