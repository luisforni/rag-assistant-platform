"""Audit log query endpoint.

Superusers see all entries; regular users see only their own.
"""
from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DBSession
from app.models.audit_log import AuditLog

router = APIRouter(prefix="/audit-logs", tags=["audit"])


class AuditLogOut(BaseModel):
    id: str
    user_id: str | None
    action: str
    resource_type: str | None
    resource_id: str | None
    detail: dict | None
    ip_address: str | None
    created_at: str


class AuditLogPage(BaseModel):
    items: list[AuditLogOut]
    total: int
    skip: int
    limit: int


def _to_out(log: AuditLog) -> AuditLogOut:
    return AuditLogOut(
        id=str(log.id),
        user_id=str(log.user_id) if log.user_id else None,
        action=log.action,
        resource_type=log.resource_type,
        resource_id=log.resource_id,
        detail=log.detail,
        ip_address=log.ip_address,
        created_at=log.created_at.isoformat(),
    )


@router.get("/", response_model=AuditLogPage)
async def list_audit_logs(
    current_user: CurrentUser,
    db: DBSession,
    skip: int = Query(0, ge=0, description="Items to skip"),
    limit: int = Query(50, ge=1, le=200, description="Page size (max 200)"),
    action: str | None = Query(None, description="Filter by action prefix, e.g. 'document'"),
):
    """Return paginated audit log entries."""
    base_q = select(AuditLog)
    if not current_user.is_superuser:
        # Regular users can only see their own audit trail
        base_q = base_q.where(AuditLog.user_id == current_user.id)
    if action:
        base_q = base_q.where(AuditLog.action.startswith(action))

    total = await db.scalar(select(func.count()).select_from(base_q.subquery()))
    result = await db.execute(
        base_q.order_by(AuditLog.created_at.desc()).offset(skip).limit(limit)
    )
    logs = result.scalars().all()

    return AuditLogPage(
        items=[_to_out(log) for log in logs],
        total=total or 0,
        skip=skip,
        limit=limit,
    )
