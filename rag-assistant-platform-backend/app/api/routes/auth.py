"""Authentication routes: register, login, token refresh, me."""
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr, field_validator
import re

from sqlalchemy import select

from app.api.deps import CurrentUser, DBSession, TokenDep
from app.core.config import settings
from app.core.limiter import limiter
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_password_hash,
    verify_password,
)
from app.core.token_denylist import is_revoked, revoke
from app.models.organization import OrgRole, Organization, OrganizationMember
from app.models.user import User
from app.services.audit_service import log_action

router = APIRouter(prefix="/auth", tags=["auth"])

_PASSWORD_RE = re.compile(r"^(?=.*[A-Z])(?=.*[0-9]).{8,}$")


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class UserCreate(BaseModel):
    email: EmailStr
    full_name: str
    password: str

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if not _PASSWORD_RE.match(v):
            raise ValueError(
                "Password must be at least 8 characters, "
                "contain one uppercase letter and one digit."
            )
        return v


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    is_active: bool
    is_superuser: bool


class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: str


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(payload: UserCreate, db: DBSession):
    existing = await db.execute(select(User).where(User.email == payload.email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        email=payload.email,
        full_name=payload.full_name,
        hashed_password=get_password_hash(payload.password),
    )
    db.add(user)
    await db.flush()  # populate user.id before creating the org

    # Auto-create a personal workspace so the new user has an org from day 1.
    personal_org = Organization(
        name=f"{payload.full_name}'s Workspace",
        slug=f"personal-{str(user.id)[:8]}",
        is_personal=True,
    )
    db.add(personal_org)
    await db.flush()  # populate personal_org.id

    db.add(OrganizationMember(org_id=personal_org.id, user_id=user.id, role=OrgRole.OWNER))
    await db.commit()
    await db.refresh(user)
    return UserOut(
        id=str(user.id),
        email=user.email,
        full_name=user.full_name,
        is_active=user.is_active,
        is_superuser=user.is_superuser,
    )


@router.post("/token", response_model=Token)
@limiter.limit(settings.RATE_LIMIT_AUTH)
async def login(request: Request, form_data: OAuth2PasswordRequestForm = Depends(), db: DBSession = None):  # noqa: B008
    result = await db.execute(select(User).where(User.email == form_data.username))
    user: User | None = result.scalar_one_or_none()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    log_action(
        db,
        user_id=str(user.id),
        action="auth.login",
        resource_type="user",
        resource_id=str(user.id),
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
    return Token(
        access_token=create_access_token(subject=str(user.id)),
        refresh_token=create_refresh_token(subject=str(user.id)),
    )


@router.post("/refresh", response_model=Token)
async def refresh_tokens(body: RefreshRequest, db: DBSession):
    """Exchange a valid refresh token for a new access + refresh token pair.

    The supplied refresh token is immediately revoked after use (token rotation),
    so each refresh token can only be used once.
    """
    payload = decode_token(body.refresh_token, expected_type="refresh")
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired refresh token",
        )

    # Reject already-revoked tokens (replayed or post-logout tokens)
    old_jti: str | None = payload.get("jti")
    if old_jti and await is_revoked(old_jti):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has already been used or revoked",
        )

    user_id: str = payload.get("sub", "")
    result = await db.execute(select(User).where(User.id == user_id))
    user: User | None = result.scalar_one_or_none()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    new_tokens = Token(
        access_token=create_access_token(str(user.id)),
        refresh_token=create_refresh_token(str(user.id)),
    )

    # Rotate: revoke the consumed refresh token so it cannot be replayed
    if old_jti:
        await revoke(old_jti, exp=int(payload["exp"]))

    return new_tokens


@router.get("/me", response_model=UserOut)
async def get_me(current_user: CurrentUser) -> UserOut:
    """Return the currently authenticated user's profile."""
    return UserOut(
        id=str(current_user.id),
        email=current_user.email,
        full_name=current_user.full_name,
        is_active=current_user.is_active,
        is_superuser=current_user.is_superuser,
    )


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    request: Request,
    token: TokenDep,
    body: LogoutRequest,
    current_user: CurrentUser,
    db: DBSession,
):
    """Revoke the current access token and (optionally) the refresh token.

    The client should send the refresh token in the request body so both
    tokens are invalidated server-side immediately.  Tokens are added to a
    Redis denylist that expires them naturally when their TTL runs out.
    """
    # Revoke access token
    access_payload = decode_token(token, expected_type="access")
    if access_payload:
        access_jti: str | None = access_payload.get("jti")
        if access_jti:
            await revoke(access_jti, exp=int(access_payload["exp"]))

    # Revoke refresh token if supplied
    if body.refresh_token:
        refresh_payload = decode_token(body.refresh_token, expected_type="refresh")
        if refresh_payload:
            refresh_jti: str | None = refresh_payload.get("jti")
            if refresh_jti:
                await revoke(refresh_jti, exp=int(refresh_payload["exp"]))

    log_action(
        db,
        user_id=str(current_user.id),
        action="auth.logout",
        resource_type="user",
        resource_id=str(current_user.id),
        ip_address=request.client.host if request.client else None,
    )
    await db.commit()
