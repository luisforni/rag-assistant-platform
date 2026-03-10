"""Unit tests for Celery worker tasks (no real DB, Celery, or Chroma required)."""
import pytest
from pathlib import Path
from unittest.mock import MagicMock, patch, call

from app.models.document import DocumentStatus


# ---------------------------------------------------------------------------
# _update_doc_status
# ---------------------------------------------------------------------------

def test_update_doc_status_issues_update_and_commits():
    """`_update_doc_status` executes an ORM UPDATE and calls session.commit."""
    from app.workers.tasks import _update_doc_status

    mock_session = MagicMock()
    _update_doc_status(mock_session, "doc-abc", DocumentStatus.PROCESSING)

    mock_session.execute.assert_called_once()
    mock_session.commit.assert_called_once()


def test_update_doc_status_with_chunk_count():
    from app.workers.tasks import _update_doc_status

    mock_session = MagicMock()
    _update_doc_status(mock_session, "doc-xyz", DocumentStatus.READY, chunk_count=7)

    mock_session.execute.assert_called_once()
    mock_session.commit.assert_called_once()


def test_update_doc_status_with_error_message():
    from app.workers.tasks import _update_doc_status

    mock_session = MagicMock()
    _update_doc_status(mock_session, "doc-fail", DocumentStatus.FAILED, error="Embedding failed")

    mock_session.execute.assert_called_once()
    mock_session.commit.assert_called_once()


# ---------------------------------------------------------------------------
# process_document
# ---------------------------------------------------------------------------

def _make_session_ctx(mock_session):
    """Return a synchronous context manager that yields mock_session."""
    ctx = MagicMock()
    ctx.__enter__ = MagicMock(return_value=mock_session)
    ctx.__exit__ = MagicMock(return_value=False)
    return ctx


def test_process_document_success_marks_ready(tmp_path):
    """Happy path: file exists, RAG indexes it, doc is marked READY."""
    from app.workers.tasks import process_document

    test_file = tmp_path / "hello.txt"
    test_file.write_text("Some document content here")

    mock_self = MagicMock()
    mock_rag = MagicMock()
    mock_rag.index_document.return_value = 4
    mock_session = MagicMock()

    with patch("app.workers.tasks.RAGService", return_value=mock_rag), \
         patch("app.workers.tasks.Session", return_value=_make_session_ctx(mock_session)), \
         patch("app.workers.tasks._update_doc_status") as mock_update:

        result = process_document(mock_self, "doc-001", str(test_file), "text/plain")

    assert result == {"doc_id": "doc-001", "chunks": 4, "status": "ready"}

    # First status update: PROCESSING
    assert mock_update.call_args_list[0][0][2] == DocumentStatus.PROCESSING
    # Second status update: READY with chunk_count
    assert mock_update.call_args_list[1][0][2] == DocumentStatus.READY
    assert mock_update.call_args_list[1][1]["chunk_count"] == 4

    mock_rag.index_document.assert_called_once_with("doc-001", test_file, "text/plain")


def test_process_document_file_not_found_marks_failed(tmp_path):
    """When the file is missing, the doc is marked FAILED and retry is called."""
    from app.workers.tasks import process_document

    missing_path = str(tmp_path / "nonexistent.txt")
    mock_self = MagicMock()
    mock_self.retry.side_effect = RuntimeError("retry invoked")
    mock_rag = MagicMock()
    mock_session = MagicMock()

    with patch("app.workers.tasks.RAGService", return_value=mock_rag), \
         patch("app.workers.tasks.Session", return_value=_make_session_ctx(mock_session)), \
         patch("app.workers.tasks._update_doc_status") as mock_update:

        with pytest.raises(RuntimeError, match="retry invoked"):
            process_document(mock_self, "doc-404", missing_path, "text/plain")

    statuses = [c[0][2] for c in mock_update.call_args_list]
    assert DocumentStatus.PROCESSING in statuses
    assert DocumentStatus.FAILED in statuses
    mock_self.retry.assert_called_once()


def test_process_document_rag_error_marks_failed(tmp_path):
    """RAGService failure marks doc as FAILED and triggers retry."""
    from app.workers.tasks import process_document

    test_file = tmp_path / "doc.txt"
    test_file.write_text("content")

    mock_self = MagicMock()
    mock_self.retry.side_effect = RuntimeError("retry invoked")
    mock_rag = MagicMock()
    mock_rag.index_document.side_effect = ValueError("Chroma unavailable")
    mock_session = MagicMock()

    with patch("app.workers.tasks.RAGService", return_value=mock_rag), \
         patch("app.workers.tasks.Session", return_value=_make_session_ctx(mock_session)), \
         patch("app.workers.tasks._update_doc_status") as mock_update:

        with pytest.raises(RuntimeError, match="retry invoked"):
            process_document(mock_self, "doc-err", str(test_file), "text/plain")

    statuses = [c[0][2] for c in mock_update.call_args_list]
    assert DocumentStatus.FAILED in statuses


# ---------------------------------------------------------------------------
# delete_document_vectors
# ---------------------------------------------------------------------------

def test_delete_document_vectors_calls_rag_delete():
    """`delete_document_vectors` delegates to RAGService.delete_document."""
    from app.workers.tasks import delete_document_vectors

    mock_rag = MagicMock()
    with patch("app.workers.tasks.RAGService", return_value=mock_rag):
        delete_document_vectors("doc-del-999")

    mock_rag.delete_document.assert_called_once_with("doc-del-999")
