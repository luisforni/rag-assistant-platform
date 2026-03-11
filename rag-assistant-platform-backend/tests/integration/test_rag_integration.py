"""
Integration tests: RAG pipeline with a real ChromaDB EphemeralClient.

These tests exercise the full indexing → retrieval flow without any mocks
except for the embedding model (replaced with a deterministic hash-vector
stub) and the reranker (disabled).  Every ChromaDB operation — upsert,
HNSW index build, metadata-filtered query, deletion — runs real code.

Run with:
    pytest tests/integration/ -v -m integration
"""
from pathlib import Path

import pytest

from app.services.rag_service import (
    RAGService,
    _chunk_text,
    _chunk_character,
    _chunk_semantic,
    _split_sentences,
)

pytestmark = pytest.mark.integration


# ---------------------------------------------------------------------------
# Chunking helpers (pure unit — no ChromaDB needed)
# ---------------------------------------------------------------------------

class TestSentenceSplitter:
    def test_splits_on_period(self):
        text = "First sentence. Second sentence. Third sentence."
        sents = _split_sentences(text)
        assert len(sents) == 3
        assert sents[0].startswith("First")

    def test_does_not_split_abbreviations(self):
        text = "Dr. Smith works at Corp. Inc. He is great."
        sents = _split_sentences(text)
        # The split should NOT break "Dr." or "Corp. Inc." into separate sentences
        # — there should be fewer than 4 sentences
        assert len(sents) < 4

    def test_handles_empty_string(self):
        assert _split_sentences("") == []

    def test_handles_single_sentence(self):
        sents = _split_sentences("Hello world!")
        assert len(sents) == 1
        assert "Hello world" in sents[0]


class TestSemanticChunker:
    def test_produces_non_empty_chunks(self):
        text = ("Sentence %d ends here. " * 20) % tuple(range(20))
        chunks = _chunk_semantic(text, max_chars=200, overlap_sentences=1)
        assert len(chunks) > 0
        assert all(c.strip() for c in chunks)

    def test_respects_max_chars(self):
        text = ("A" * 50 + ". ") * 20
        chunks = _chunk_semantic(text, max_chars=150, overlap_sentences=0)
        for c in chunks:
            assert len(c) <= 200  # slight tolerance for sentence boundary

    def test_overlap_shares_sentences(self):
        # Build text with clearly distinct short sentences
        sentences = [f"Sentence {chr(65 + i)} is here." for i in range(10)]
        text = " ".join(sentences)
        chunks = _chunk_semantic(text, max_chars=80, overlap_sentences=1)
        if len(chunks) > 1:
            # The last sentence of chunk N should appear at the start of chunk N+1
            last_sent_of_first = chunks[0].split(".")[-2].strip() + "."
            assert last_sent_of_first in chunks[1]

    def test_single_chunk_for_short_text(self):
        short = "Just one sentence here."
        chunks = _chunk_semantic(short, max_chars=512, overlap_sentences=1)
        assert len(chunks) == 1
        assert chunks[0] == short


class TestCharacterChunker:
    def test_chunk_text_character_fallback(self):
        text = "X" * 500
        chunks = _chunk_character(text, size=100, overlap=10)
        assert len(chunks) >= 5
        assert all(len(c) <= 100 for c in chunks)

    def test_chunk_text_overlap(self):
        text = "ABCDE" * 100
        chunks = _chunk_character(text, size=50, overlap=10)
        assert chunks[0][-10:] == chunks[1][:10]

    def test_chunk_text_short_document_returns_single_chunk(self):
        short = "tiny"
        assert _chunk_character(short, size=512, overlap=64) == [short]

    def test_chunk_text_dispatcher_does_not_raise(self):
        """_chunk_text() reads from settings; just verify it runs without error."""
        result = _chunk_text("Hello world. This is a test sentence.")
        assert isinstance(result, list)
        assert len(result) >= 1


# ---------------------------------------------------------------------------
# ChromaDB integration: indexing
# ---------------------------------------------------------------------------

class TestIndexDocument:
    def test_indexes_txt_and_returns_chunk_count(self, rag_service: RAGService, sample_txt: Path):
        n = rag_service.index_document("doc-001", sample_txt, "text/plain", org_id="org-A")
        assert n >= 1

    def test_indexed_chunks_are_stored_in_chroma(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("doc-002", sample_txt, "text/plain", org_id="org-A")

        stored = rag_service._collection.get(where={"doc_id": "doc-002"})
        assert len(stored["ids"]) >= 1
        assert all(i.startswith("doc-002::") for i in stored["ids"])

    def test_metadata_contains_org_id(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("doc-003", sample_txt, "text/plain", org_id="org-B")

        stored = rag_service._collection.get(where={"doc_id": "doc-003"}, include=["metadatas"])
        for meta in stored["metadatas"]:
            assert meta["org_id"] == "org-B"

    def test_upsert_is_idempotent(self, rag_service: RAGService, sample_txt: Path):
        n1 = rag_service.index_document("doc-004", sample_txt, "text/plain", org_id="org-A")
        n2 = rag_service.index_document("doc-004", sample_txt, "text/plain", org_id="org-A")
        assert n1 == n2

        # Collection should NOT double the chunks after upsert
        stored = rag_service._collection.get(where={"doc_id": "doc-004"})
        assert len(stored["ids"]) == n1

    def test_empty_file_returns_zero_chunks(self, rag_service: RAGService, tmp_path: Path):
        empty = tmp_path / "empty.txt"
        empty.write_text("", encoding="utf-8")
        n = rag_service.index_document("doc-empty", empty, "text/plain", org_id="org-A")
        assert n == 0


# ---------------------------------------------------------------------------
# ChromaDB integration: retrieval
# ---------------------------------------------------------------------------

class TestRetrieve:
    def test_retrieve_returns_list(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("doc-010", sample_txt, "text/plain", org_id="org-A")
        results = rag_service.retrieve("FastAPI", org_id="org-A")
        assert isinstance(results, list)

    def test_retrieve_returns_at_most_n_results(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("doc-011", sample_txt, "text/plain", org_id="org-A")
        results = rag_service.retrieve("Python", org_id="org-A", n_results=2)
        assert len(results) <= 2

    def test_retrieve_respects_org_isolation(self, rag_service: RAGService, sample_txt: Path):
        """Documents indexed under org-X must not appear in queries for org-Y."""
        rag_service.index_document("doc-012", sample_txt, "text/plain", org_id="org-X")

        results_x = rag_service.retrieve("vector database", org_id="org-X")
        results_y = rag_service.retrieve("vector database", org_id="org-Y")

        assert len(results_x) >= 1  # org-X sees its own docs
        assert len(results_y) == 0  # org-Y sees nothing

    def test_retrieve_on_empty_collection_returns_empty_list(self, rag_service: RAGService):
        results = rag_service.retrieve("anything", org_id="org-empty")
        assert results == []

    def test_retrieve_chunks_are_strings(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("doc-013", sample_txt, "text/plain", org_id="org-A")
        results = rag_service.retrieve("ChromaDB", org_id="org-A")
        assert all(isinstance(r, str) and r.strip() for r in results)

    def test_retrieve_multiple_docs_same_org(self, rag_service: RAGService, tmp_path: Path):
        for i, content in enumerate(["Document alpha about databases.", "Document beta about APIs."]):
            p = tmp_path / f"doc{i}.txt"
            p.write_text(content, encoding="utf-8")
            rag_service.index_document(f"multi-{i}", p, "text/plain", org_id="org-shared")

        results = rag_service.retrieve("databases", org_id="org-shared", n_results=5)
        assert len(results) >= 1


# ---------------------------------------------------------------------------
# ChromaDB integration: deletion
# ---------------------------------------------------------------------------

class TestDeleteDocument:
    def test_delete_removes_all_chunks(self, rag_service: RAGService, sample_txt: Path):
        rag_service.index_document("del-001", sample_txt, "text/plain", org_id="org-A")

        # Verify chunks exist
        before = rag_service._collection.get(where={"doc_id": "del-001"})
        assert len(before["ids"]) > 0

        rag_service.delete_document("del-001")

        after = rag_service._collection.get(where={"doc_id": "del-001"})
        assert len(after["ids"]) == 0

    def test_delete_is_org_safe(self, rag_service: RAGService, sample_txt: Path):
        """Deleting doc-A must not affect doc-B even if indexed in the same org."""
        rag_service.index_document("keep-001", sample_txt, "text/plain", org_id="org-A")
        rag_service.index_document("del-002", sample_txt, "text/plain", org_id="org-A")

        rag_service.delete_document("del-002")

        kept = rag_service._collection.get(where={"doc_id": "keep-001"})
        assert len(kept["ids"]) > 0

    def test_delete_nonexistent_document_is_safe(self, rag_service: RAGService):
        """Calling delete on an unknown doc_id must not raise."""
        rag_service.delete_document("nonexistent-doc")  # should not raise


# ---------------------------------------------------------------------------
# ChromaDB integration: multi-document retrieval ordering
# ---------------------------------------------------------------------------

class TestMultiDocument:
    def test_collection_count_increases_with_each_document(
        self, rag_service: RAGService, tmp_path: Path
    ):
        counts = []
        for i in range(3):
            p = tmp_path / f"f{i}.txt"
            p.write_text(f"Content for document number {i}. " * 10, encoding="utf-8")
            rag_service.index_document(f"count-{i}", p, "text/plain", org_id="org-A")
            counts.append(rag_service._collection.count())

        assert counts[0] < counts[1] < counts[2]

    def test_chunks_from_deleted_doc_not_returned(
        self, rag_service: RAGService, tmp_path: Path
    ):
        kept = tmp_path / "kept.txt"
        dropped = tmp_path / "dropped.txt"
        kept.write_text("Retrieval and vector search are useful. " * 5, encoding="utf-8")
        dropped.write_text("This document will be deleted. " * 5, encoding="utf-8")

        rag_service.index_document("kept-doc", kept, "text/plain", org_id="org-A")
        rag_service.index_document("dropped-doc", dropped, "text/plain", org_id="org-A")

        rag_service.delete_document("dropped-doc")

        results = rag_service.retrieve("document deleted", org_id="org-A", n_results=10)
        assert not any("will be deleted" in r for r in results)
