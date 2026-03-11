"""Audit logging service.

Usage in a route handler::

    from app.services.audit_service import log_action

    log_action(db, user_id=str(user.id), action="auth.login", ip_address=ip)
    await db.commit()   # caller is responsible for committing
"""
from __future__ import annotations

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog


def log_action(
    db: AsyncSession,
    *,
    user_id: str,
    action: str,
    org_id: str | None = None,
    resource_type: str | None = None,
    resource_id: str | None = None,
    detail: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> None:
    """Add an AuditLog entry to the current session.

    This function is intentionally synchronous — ``db.add()`` does not require
    an await.  The caller must call ``await db.commit()`` to persist the entry.
    """
    entry = AuditLog(
        user_id=user_id,
        org_id=org_id,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        detail=detail,
        ip_address=ip_address,
    )
    db.add(entry)
