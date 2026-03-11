import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, JSON, String
from sqlalchemy.dialects.postgresql import UUID

from app.models.user import Base


class AuditLog(Base):
    """Immutable record of user actions for security auditing."""

    __tablename__ = "audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # Organization the action was performed in (nullable for pre-org rows).
    org_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    # e.g. "document.upload", "document.delete", "document.download", "auth.login"
    action = Column(String, nullable=False, index=True)
    resource_type = Column(String, nullable=True)   # "document", "user", …
    resource_id = Column(String, nullable=True)     # UUID of the affected object
    detail = Column(JSON, nullable=True)            # arbitrary structured metadata
    ip_address = Column(String, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )
