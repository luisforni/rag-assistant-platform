"""Chat endpoint: RAG + LLM answer generation, with optional SSE streaming."""
import asyncio
import json
from typing import AsyncIterator

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app.api.deps import ActiveOrg, CurrentUser
from app.core.config import settings
from app.core.limiter import limiter
from app.services.llm_service import LLMService

router = APIRouter(prefix="/chat", tags=["chat"])


class ChatMessage(BaseModel):
    role: str   # "user" | "assistant"
    content: str


class ChatRequest(BaseModel):
    question: str
    history: list[ChatMessage] = []
    stream: bool = False


class ChatResponse(BaseModel):
    answer: str
    sources_count: int = 0


def _get_llm_service() -> LLMService:
    """Lazy-instantiate the LLM service per request to avoid startup failures."""
    return LLMService()


@router.post("/", response_model=ChatResponse)
@limiter.limit(settings.RATE_LIMIT_CHAT)
async def chat(request: Request, payload: ChatRequest, current_user: CurrentUser, active_org: ActiveOrg):
    """
    Accepts a question and optional conversation history.
    Retrieves relevant document chunks via RAG, then generates an answer with the LLM.
    Set `stream: true` to receive a Server-Sent Events response instead.
    """
    history = [{"role": m.role, "content": m.content} for m in payload.history]
    svc = _get_llm_service()

    org_id = str(active_org.id)

    if payload.stream:
        return StreamingResponse(
            _stream_response(svc, payload.question, history, org_id),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    answer, sources_count = await svc.chat_with_sources(payload.question, history, org_id=org_id)
    return ChatResponse(answer=answer, sources_count=sources_count)


async def _stream_response(
    svc: LLMService, question: str, history: list[dict], org_id: str
) -> AsyncIterator[str]:
    """Yield SSE-formatted token chunks then a final [DONE] sentinel."""
    try:
        async for token in svc.stream(question, history, org_id=org_id):
            data = json.dumps({"token": token})
            yield f"data: {data}\n\n"
    except Exception as exc:  # noqa: BLE001
        error_data = json.dumps({"error": str(exc)})
        yield f"data: {error_data}\n\n"
    finally:
        yield "data: [DONE]\n\n"

