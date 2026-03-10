"""LLM service: wraps OpenAI chat completions with RAG context injection."""
from typing import AsyncIterator

from openai import AsyncOpenAI

from app.core.config import settings
from app.services.rag_service import RAGService

SYSTEM_PROMPT = """You are a helpful AI assistant integrated into an enterprise platform.
Answer questions accurately using ONLY the provided context snippets.
If the context does not contain enough information, say so clearly.
Respond in the same language as the user's question."""


class LLMService:
    def __init__(self, rag: RAGService | None = None):
        self._client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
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

    async def chat(self, question: str, conversation_history: list[dict] | None = None) -> str:
        """
        Retrieve relevant context via RAG, then call the LLM.
        conversation_history: list of {"role": "user"|"assistant", "content": str}
        """
        answer, _ = await self.chat_with_sources(question, conversation_history or [])
        return answer

    async def chat_with_sources(
        self, question: str, conversation_history: list[dict]
    ) -> tuple[str, int]:
        """Like `chat` but also returns the number of context chunks used."""
        context_chunks = self._rag.retrieve(question)
        messages = self._build_messages(question, context_chunks, conversation_history)

        response = await self._client.chat.completions.create(
            model=settings.LLM_MODEL,
            messages=messages,
            temperature=settings.LLM_TEMPERATURE,
            max_tokens=1024,
        )
        return response.choices[0].message.content or "", len(context_chunks)

    async def stream(
        self, question: str, conversation_history: list[dict]
    ) -> AsyncIterator[str]:
        """Yield tokens one at a time using OpenAI streaming."""
        context_chunks = self._rag.retrieve(question)
        messages = self._build_messages(question, context_chunks, conversation_history)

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

