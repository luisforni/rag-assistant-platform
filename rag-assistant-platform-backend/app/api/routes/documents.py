"""Document upload, listing (paginated), download, status, and delete routes."""
import mimetypes
import re
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select

from app.api.deps import ActiveOrg, CurrentUser, DBSession
from app.core.config import settings
from app.models.document import Document, DocumentStatus
from app.services.audit_service import log_action
from app.workers.tasks import delete_document_vectors, process_document

router = APIRouter(prefix="/documents", tags=["documents"])

UPLOAD_DIR = Path("/tmp/rag_uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


class DocumentOut(BaseModel):
    id: str
    title: str
    filename: str
    status: str
    chunk_count: int
    size_bytes: int
    error_message: str | None = None


class DocumentPage(BaseModel):
    items: list[DocumentOut]
    total: int
    skip: int
    limit: int


def _doc_to_out(d: Document) -> DocumentOut:
    return DocumentOut(
        id=str(d.id),
        title=d.title,
        filename=d.filename,
        status=d.status,
        chunk_count=d.chunk_count or 0,
        size_bytes=d.size_bytes,
        error_message=d.error_message,
    )


@router.post("/upload", response_model=DocumentOut, status_code=status.HTTP_202_ACCEPTED)
async def upload_document(
    request: Request, file: UploadFile, current_user: CurrentUser, active_org: ActiveOrg, db: DBSession
):
    """Upload a document and enqueue background indexing via Celery."""
    raw_name = Path(file.filename or "upload").name
    safe_name = re.sub(r"[^\w.\-]", "_", raw_name)
    ext = Path(safe_name).suffix.lstrip(".").lower()
    if ext not in settings.ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=415, detail=f"Extension '{ext}' not allowed")

    content = await file.read()
    if len(content) > settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File too large")

    doc_id = str(uuid.uuid4())
    dest = UPLOAD_DIR / f"{doc_id}.{ext}"
    dest.write_bytes(content)

    mime_type, _ = mimetypes.guess_type(safe_name)
    mime_type = mime_type or "application/octet-stream"

    doc = Document(
        id=doc_id,
        title=safe_name,
        filename=safe_name,
        mime_type=mime_type,
        size_bytes=len(content),
        owner_id=current_user.id,
        org_id=active_org.id,
        status=DocumentStatus.PENDING,
    )
    db.add(doc)
    log_action(
        db,
        user_id=str(current_user.id),
        org_id=str(active_org.id),
        action="document.upload",
        resource_type="document",
        resource_id=doc_id,
        detail={"filename": safe_name, "size_bytes": len(content), "mime_type": mime_type},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()

    process_document.apply_async(
        args=[doc_id, str(dest), mime_type, str(active_org.id)], task_id=doc_id
    )

    return _doc_to_out(doc)


@router.get("/", response_model=DocumentPage)
async def list_documents(
    current_user: CurrentUser,
    active_org: ActiveOrg,
    db: DBSession,
    skip: int = Query(0, ge=0, description="Items to skip"),
    limit: int = Query(20, ge=1, le=100, description="Page size (max 100)"),
):
    """Return a paginated list of the active org's documents.

    Legacy documents with ``org_id=NULL`` uploaded before multi-tenancy was
    enabled are still shown to their original owner.
    """
    base_q = select(Document).where(
        or_(
            Document.org_id == active_org.id,
            (Document.org_id.is_(None)) & (Document.owner_id == current_user.id),
        )
    )
    total = await db.scalar(select(func.count()).select_from(base_q.subquery()))
    result = await db.execute(
        base_q.order_by(Document.created_at.desc()).offset(skip).limit(limit)
    )
    docs = result.scalars().all()
    return DocumentPage(
        items=[_doc_to_out(d) for d in docs],
        total=total or 0,
        skip=skip,
        limit=limit,
    )


@router.get("/{doc_id}/download")
async def download_document(
    doc_id: str, request: Request, current_user: CurrentUser, active_org: ActiveOrg, db: DBSession
):
    """Download the original uploaded file."""
    result = await db.execute(
        select(Document).where(
            Document.id == doc_id,
            or_(
                Document.org_id == active_org.id,
                (Document.org_id.is_(None)) & (Document.owner_id == current_user.id),
            ),
        )
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    ext = Path(doc.filename).suffix.lstrip(".").lower()
    path = UPLOAD_DIR / f"{doc_id}.{ext}"
    if not path.exists():
        raise HTTPException(status_code=410, detail="File no longer available on disk")

    log_action(
        db,
        user_id=str(current_user.id),
        org_id=str(active_org.id),
        action="document.download",
        resource_type="document",
        resource_id=doc_id,
        detail={"filename": doc.filename},
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()

    return FileResponse(path=str(path), filename=doc.filename, media_type=doc.mime_type)


@router.get("/{doc_id}", response_model=DocumentOut)
async def get_document(doc_id: str, current_user: CurrentUser, active_org: ActiveOrg, db: DBSession):
    """Get status and metadata of a specific document."""
    result = await db.execute(
        select(Document).where(
            Document.id == doc_id,
            or_(
                Document.org_id == active_org.id,
                (Document.org_id.is_(None)) & (Document.owner_id == current_user.id),
            ),
        )
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return _doc_to_out(doc)


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(
    doc_id: str, request: Request, current_user: CurrentUser, active_org: ActiveOrg, db: DBSession
):
    result = await db.execute(
        select(Document).where(
            Document.id == doc_id,
            or_(
                Document.org_id == active_org.id,
                (Document.org_id.is_(None)) & (Document.owner_id == current_user.id),
            ),
        )
    )
    doc = result.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")

    log_action(
        db,
        user_id=str(current_user.id),
        org_id=str(active_org.id),
        action="document.delete",
        resource_type="document",
        resource_id=doc_id,
        detail={"filename": doc.filename},
        ip_address=request.client.host if request.client else None,
    )
    await db.delete(doc)
    await db.commit()
    delete_document_vectors.delay(doc_id)
