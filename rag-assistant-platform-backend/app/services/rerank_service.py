"""Cross-encoder reranking service using sentence-transformers."""
from functools import lru_cache

from sentence_transformers import CrossEncoder

from app.core.config import settings


class RerankService:
    """Wraps a sentence-transformers CrossEncoder for passage reranking.

    The model is loaded lazily on first use so it does not impact startup
    time when reranking is disabled.
    """

    def __init__(self, model_name: str = settings.RERANK_MODEL):
        self._model = CrossEncoder(model_name, max_length=512)

    def rerank(
        self,
        query: str,
        passages: list[str],
        top_k: int,
    ) -> list[str]:
        """Score every (query, passage) pair and return the top-k passages.

        Args:
            query:    The user's search query.
            passages: Candidate passages retrieved by vector similarity.
            top_k:    Number of passages to keep after reranking.

        Returns:
            List of passages ordered by cross-encoder score (best first),
            truncated to ``top_k``.
        """
        if not passages:
            return passages

        pairs = [(query, passage) for passage in passages]
        scores: list[float] = self._model.predict(pairs).tolist()

        ranked = sorted(
            zip(scores, passages),
            key=lambda x: x[0],
            reverse=True,
        )
        return [passage for _, passage in ranked[:top_k]]


@lru_cache()
def get_rerank_service() -> RerankService:
    return RerankService()
