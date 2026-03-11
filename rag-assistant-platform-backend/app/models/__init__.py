# Import all models so that Base.metadata is fully populated whenever
# this package is imported (needed by Alembic autogenerate and test fixtures).
from app.models.user import User, Base  # noqa: F401
from app.models.document import Document  # noqa: F401
from app.models.audit_log import AuditLog  # noqa: F401
from app.models.organization import Organization, OrganizationMember  # noqa: F401
