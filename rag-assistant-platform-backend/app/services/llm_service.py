"""LLM service: wraps Ollama chat completions (OpenAI-compatible API) with RAG context injection."""
import time
from typing import AsyncIterator

from openai import AsyncOpenAI

from app.core.config import settings
from app.core.metrics import (
    ACTIVE_SSE_STREAMS,
    LLM_REQUEST_DURATION,
    LLM_REQUESTS_TOTAL,
    LLM_TOKENS_ESTIMATED,
)
from app.services.rag_service import RAGService

SYSTEM_PROMPT = """You are a helpful AI assistant integrated into an enterprise platform.
Answer questions accurately using ONLY the provided context snippets.
If the context does not contain enough information, say so clearly.
Respond in the same language as the user's question."""


class LLMService:
    def __init__(self, rag: RAGService | None = None):
        self._client = AsyncOpenAI(
            base_url=settings.OLLAMA_BASE_URL,
            api_key="ollama",  # Ollama doesn't require a real key
        )
        self._rag = rag or RAGService()

    def _build_messages(self, question: str, context_chunks: list[str], history: list[dict]) -> list[dict]:
        context_block = "\n\n---\n\n".join(context_chunks) if context_chunks else "No context available."
        messages: list[dict] = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "system", "content": f"<context>\n{context_block}\n</context>"},
        ]
        if history:
            messages.extend(history[-10:])  # keep last 10 turns
        messages.append({"role": "user", "content": question})
        return messages

    async def chat(
        self,
        question: str,
        conversation_history: list[dict] | None = None,
        org_id: str = "",
    ) -> str:
        """
        Retrieve relevant context via RAG, then call the LLM.
        conversation_history: list of {"role": "user"|"assistant", "content": str}
        """
        answer, _ = await self.chat_with_sources(question, conversation_history or [], org_id=org_id)
        return answer

    async def chat_with_sources(
        self, question: str, conversation_history: list[dict], org_id: str = ""
    ) -> tuple[str, int]:
        """Like `chat` but also returns the number of context chunks used."""
        context_chunks = self._rag.retrieve(question, org_id=org_id)
        messages = self._build_messages(question, context_chunks, conversation_history)
        LLM_TOKENS_ESTIMATED.observe(len(context_chunks))

        _t0 = time.perf_counter()
        try:
            response = await self._client.chat.completions.create(
                model=settings.LLM_MODEL,
                messages=messages,
                temperature=settings.LLM_TEMPERATURE,
                max_tokens=1024,
            )
            LLM_REQUESTS_TOTAL.labels(model=settings.LLM_MODEL, status="success").inc()
            return response.choices[0].message.content or "", len(context_chunks)
        except Exception:
            LLM_REQUESTS_TOTAL.labels(model=settings.LLM_MODEL, status="error").inc()
            raise
        finally:
            LLM_REQUEST_DURATION.labels(model=settings.LLM_MODEL, stream="false").observe(
                time.perf_counter() - _t0
            )

    async def stream(
        self, question: str, conversation_history: list[dict], org_id: str = ""
    ) -> AsyncIterator[str]:
        """Yield tokens one at a time using OpenAI streaming."""
        context_chunks = self._rag.retrieve(question, org_id=org_id)
        messages = self._build_messages(question, context_chunks, conversation_history)
        LLM_TOKENS_ESTIMATED.observe(len(context_chunks))

        ACTIVE_SSE_STREAMS.inc()
        _t0 = time.perf_counter()
        try:
            async with await self._client.chat.completions.create(
                model=settings.LLM_MODEL,
                messages=messages,
                temperature=settings.LLM_TEMPERATURE,
                max_tokens=1024,
                stream=True,
            ) as stream:
                async for chunk in stream:
                    token = chunk.choices[0].delta.content
                    if token:
                        yield token
            LLM_REQUESTS_TOTAL.labels(model=settings.LLM_MODEL, status="success").inc()
        except Exception:
            LLM_REQUESTS_TOTAL.labels(model=settings.LLM_MODEL, status="error").inc()
            raise
        finally:
            ACTIVE_SSE_STREAMS.dec()
            LLM_REQUEST_DURATION.labels(model=settings.LLM_MODEL, stream="true").observe(
                time.perf_counter() - _t0
            )

