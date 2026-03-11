"""Dependency injection helpers for FastAPI routes."""
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.security import decode_token
from app.core.token_denylist import is_revoked
from app.models.organization import Organization, OrganizationMember
from app.models.user import User

# ---------------------------------------------------------------------------
# Database
# ---------------------------------------------------------------------------

_engine = create_async_engine(settings.DATABASE_URL, echo=settings.DEBUG, pool_pre_ping=True)
_AsyncSessionLocal = async_sessionmaker(_engine, expire_on_commit=False)


async def get_db() -> AsyncSession:
    async with _AsyncSessionLocal() as session:
        yield session


DBSession = Annotated[AsyncSession, Depends(get_db)]

# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------

_oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/token")
TokenDep = Annotated[str, Depends(_oauth2_scheme)]


async def get_current_user(token: TokenDep, db: DBSession) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    payload = decode_token(token, expected_type="access")
    if payload is None:
        raise credentials_exception

    # Reject tokens that have been explicitly revoked (e.g. post-logout)
    jti: str | None = payload.get("jti")
    if jti and await is_revoked(jti):
        raise credentials_exception

    user_id: str = payload.get("sub")
    if user_id is None:
        raise credentials_exception

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None or not user.is_active:
        raise credentials_exception
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


# ---------------------------------------------------------------------------
# Organization (active workspace)
# ---------------------------------------------------------------------------

async def get_active_org(
    x_org_id: str | None = Header(None, alias="X-Org-ID"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Organization:
    """Resolve the active organization from the ``X-Org-ID`` request header.

    When the header is absent the user\'s personal workspace is used as the
    default, which preserves backward compatibility with clients that have not
    yet adopted the multi-tenant header.

    Raises 403 if the authenticated user is not a member of the requested org.
    """
    if x_org_id:
        res = await db.execute(
            select(OrganizationMember).where(
                OrganizationMember.org_id == x_org_id,
                OrganizationMember.user_id == current_user.id,
            )
        )
        if not res.scalar_one_or_none():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Not a member of this organization",
            )
        res = await db.execute(
            select(Organization).where(Organization.id == x_org_id)
        )
        org = res.scalar_one_or_none()
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        return org

    # Fall back to the user's personal workspace.
    res = await db.execute(
        select(Organization)
        .join(OrganizationMember, Organization.id == OrganizationMember.org_id)
        .where(
            OrganizationMember.user_id == current_user.id,
            Organization.is_personal.is_(True),
        )
    )
    org = res.scalar_one_or_none()
    if not org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Personal workspace not found — please re-register or contact support",
        )
    return org


ActiveOrg = Annotated[Organization, Depends(get_active_org)]
