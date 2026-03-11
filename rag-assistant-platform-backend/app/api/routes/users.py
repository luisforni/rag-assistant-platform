"""Admin user-management endpoints (superuser only).

Endpoints
---------
GET    /users/                 — paginated list of all users
GET    /users/{user_id}        — single user detail
PATCH  /users/{user_id}        — update is_active / is_superuser / full_name
POST   /users/{user_id}/change-password — set a new password for any user
"""
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DBSession
from app.core.security import get_password_hash
from app.models.user import User
from app.services.audit_service import log_action

router = APIRouter(prefix="/users", tags=["users"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    is_active: bool
    is_superuser: bool
    created_at: str


class UserPage(BaseModel):
    items: list[UserOut]
    total: int
    skip: int
    limit: int


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None


class PasswordChange(BaseModel):
    new_password: str

    @classmethod
    def __get_validators__(cls):
        yield cls.validate

    @classmethod
    def validate(cls, v):
        import re
        _RE = re.compile(r"^(?=.*[A-Z])(?=.*[0-9]).{8,}$")
        if not _RE.match(v.new_password if hasattr(v, "new_password") else v):
            raise ValueError(
                "Password must be ≥ 8 characters, include one uppercase letter and one digit."
            )
        return v


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _require_superuser(current_user: User) -> None:
    if not current_user.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Superuser access required",
        )


def _to_out(u: User) -> UserOut:
    return UserOut(
        id=str(u.id),
        email=u.email,
        full_name=u.full_name,
        is_active=u.is_active,
        is_superuser=u.is_superuser,
        created_at=u.created_at.isoformat(),
    )


async def _get_user_or_404(user_id: str, db: DBSession) -> User:
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("/", response_model=UserPage)
async def list_users(
    current_user: CurrentUser,
    db: DBSession,
    skip: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=200),
    email: Optional[str] = Query(None, description="Filter by email substring"),
):
    """Return a paginated list of all users. Superuser only."""
    _require_superuser(current_user)

    base_q = select(User)
    if email:
        base_q = base_q.where(User.email.ilike(f"%{email}%"))

    total = await db.scalar(select(func.count()).select_from(base_q.subquery()))
    result = await db.execute(
        base_q.order_by(User.created_at.desc()).offset(skip).limit(limit)
    )
    users = result.scalars().all()
    return UserPage(items=[_to_out(u) for u in users], total=total or 0, skip=skip, limit=limit)


@router.get("/{user_id}", response_model=UserOut)
async def get_user(user_id: str, current_user: CurrentUser, db: DBSession):
    """Return a single user by ID. Superuser only."""
    _require_superuser(current_user)
    user = await _get_user_or_404(user_id, db)
    return _to_out(user)


@router.patch("/{user_id}", response_model=UserOut)
async def update_user(
    user_id: str,
    payload: UserUpdate,
    current_user: CurrentUser,
    db: DBSession,
):
    """Update is_active, is_superuser or full_name. Superuser only.

    Guards:
    - A superuser cannot deactivate or demote themselves.
    """
    _require_superuser(current_user)
    user = await _get_user_or_404(user_id, db)

    if str(user.id) == str(current_user.id):
        if payload.is_active is False:
            raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
        if payload.is_superuser is False:
            raise HTTPException(status_code=400, detail="You cannot remove your own superuser role")

    changed: dict = {}
    if payload.full_name is not None:
        user.full_name = payload.full_name
        changed["full_name"] = payload.full_name
    if payload.is_active is not None:
        user.is_active = payload.is_active
        changed["is_active"] = payload.is_active
    if payload.is_superuser is not None:
        user.is_superuser = payload.is_superuser
        changed["is_superuser"] = payload.is_superuser

    if changed:
        log_action(
            db,
            user_id=str(current_user.id),
            action="user.update",
            resource_type="user",
            resource_id=str(user.id),
            detail=changed,
        )
        await db.commit()
        await db.refresh(user)

    return _to_out(user)


@router.post("/{user_id}/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_user_password(
    user_id: str,
    payload: PasswordChange,
    current_user: CurrentUser,
    db: DBSession,
):
    """Set a new password for any user. Superuser only.

    Validates the same strength rules as registration (≥8 chars, 1 uppercase, 1 digit).
    """
    import re
    _RE = re.compile(r"^(?=.*[A-Z])(?=.*[0-9]).{8,}$")

    _require_superuser(current_user)

    if not _RE.match(payload.new_password):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Password must be ≥ 8 characters, include one uppercase letter and one digit.",
        )

    user = await _get_user_or_404(user_id, db)
    user.hashed_password = get_password_hash(payload.new_password)

    log_action(
        db,
        user_id=str(current_user.id),
        action="user.change_password",
        resource_type="user",
        resource_id=str(user.id),
    )
    await db.commit()
