"""Organization (workspace / tenant) management routes.

Roles
-----
owner  — full control, cannot be removed if last owner
admin  — invite/remove members, rename org
member — read-only membership; can leave voluntarily
"""
import re
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, field_validator
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DBSession
from app.models.organization import OrgRole, Organization, OrganizationMember
from app.models.user import User
from app.services.audit_service import log_action

router = APIRouter(prefix="/organizations", tags=["organizations"])

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]$")


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class OrgCreate(BaseModel):
    name: str
    slug: str

    @field_validator("slug")
    @classmethod
    def slug_valid(cls, v: str) -> str:
        if not _SLUG_RE.match(v):
            raise ValueError(
                "Slug must be 3–50 chars: lowercase letters, digits and hyphens only "
                "(cannot start or end with a hyphen)."
            )
        return v


class OrgUpdate(BaseModel):
    name: str | None = None


class MemberOut(BaseModel):
    user_id: str
    email: str
    full_name: str
    role: str
    joined_at: str


class OrgOut(BaseModel):
    id: str
    name: str
    slug: str
    is_personal: bool
    created_at: str
    members: list[MemberOut] = []


class InviteRequest(BaseModel):
    email: str
    role: Literal["admin", "member"] = "member"


class RoleUpdate(BaseModel):
    role: Literal["admin", "member"]


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _require_role(member: OrganizationMember | None, *allowed: str) -> None:
    if member is None or member.role not in allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions in this organization",
        )


async def _get_membership(
    db, org_id: str, user_id
) -> OrganizationMember | None:
    res = await db.execute(
        select(OrganizationMember).where(
            OrganizationMember.org_id == org_id,
            OrganizationMember.user_id == user_id,
        )
    )
    return res.scalar_one_or_none()


async def _org_to_out(db, org: Organization) -> OrgOut:
    res = await db.execute(
        select(OrganizationMember, User)
        .join(User, OrganizationMember.user_id == User.id)
        .where(OrganizationMember.org_id == org.id)
        .order_by(OrganizationMember.joined_at)
    )
    members = [
        MemberOut(
            user_id=str(m.user_id),
            email=u.email,
            full_name=u.full_name,
            role=m.role,
            joined_at=m.joined_at.isoformat(),
        )
        for m, u in res.all()
    ]
    return OrgOut(
        id=str(org.id),
        name=org.name,
        slug=org.slug,
        is_personal=org.is_personal,
        created_at=org.created_at.isoformat(),
        members=members,
    )


async def _count_owners(db, org_id: str) -> int:
    return await db.scalar(
        select(func.count())
        .select_from(OrganizationMember)
        .where(
            OrganizationMember.org_id == org_id,
            OrganizationMember.role == OrgRole.OWNER,
        )
    ) or 0


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/", response_model=OrgOut, status_code=status.HTTP_201_CREATED)
async def create_organization(
    payload: OrgCreate, current_user: CurrentUser, db: DBSession
):
    """Create a new shared workspace. The caller becomes OWNER."""
    existing = await db.execute(
        select(Organization).where(Organization.slug == payload.slug)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Slug already taken")

    org = Organization(name=payload.name, slug=payload.slug, is_personal=False)
    db.add(org)
    await db.flush()  # populate org.id

    member = OrganizationMember(
        org_id=org.id, user_id=current_user.id, role=OrgRole.OWNER
    )
    db.add(member)
    log_action(
        db,
        user_id=str(current_user.id),
        action="org.create",
        resource_type="organization",
        resource_id=str(org.id),
        detail={"slug": payload.slug},
    )
    await db.commit()
    await db.refresh(org)
    return await _org_to_out(db, org)


@router.get("/", response_model=list[OrgOut])
async def list_my_organizations(current_user: CurrentUser, db: DBSession):
    """Return all organizations the current user is a member of."""
    res = await db.execute(
        select(Organization)
        .join(OrganizationMember, Organization.id == OrganizationMember.org_id)
        .where(OrganizationMember.user_id == current_user.id)
        .order_by(Organization.is_personal.desc(), Organization.name)
    )
    return [await _org_to_out(db, o) for o in res.scalars().all()]


@router.get("/{org_id}", response_model=OrgOut)
async def get_organization(org_id: str, current_user: CurrentUser, db: DBSession):
    """Get details of a specific organization. Membership required."""
    if not await _get_membership(db, org_id, current_user.id):
        raise HTTPException(status_code=403, detail="Not a member of this organization")
    res = await db.execute(select(Organization).where(Organization.id == org_id))
    org = res.scalar_one_or_none()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    return await _org_to_out(db, org)


@router.patch("/{org_id}", response_model=OrgOut)
async def update_organization(
    org_id: str, payload: OrgUpdate, current_user: CurrentUser, db: DBSession
):
    """Update org name. Requires admin or owner role."""
    member = await _get_membership(db, org_id, current_user.id)
    _require_role(member, OrgRole.OWNER, OrgRole.ADMIN)

    res = await db.execute(select(Organization).where(Organization.id == org_id))
    org = res.scalar_one_or_none()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")

    if payload.name:
        org.name = payload.name

    log_action(
        db,
        user_id=str(current_user.id),
        action="org.update",
        resource_type="organization",
        resource_id=org_id,
    )
    await db.commit()
    await db.refresh(org)
    return await _org_to_out(db, org)


@router.delete("/{org_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization(org_id: str, current_user: CurrentUser, db: DBSession):
    """Delete an organization. Requires OWNER. Personal workspaces cannot be deleted."""
    member = await _get_membership(db, org_id, current_user.id)
    _require_role(member, OrgRole.OWNER)

    res = await db.execute(select(Organization).where(Organization.id == org_id))
    org = res.scalar_one_or_none()
    if not org:
        raise HTTPException(status_code=404, detail="Organization not found")
    if org.is_personal:
        raise HTTPException(
            status_code=400, detail="Personal workspace cannot be deleted"
        )

    log_action(
        db,
        user_id=str(current_user.id),
        action="org.delete",
        resource_type="organization",
        resource_id=org_id,
    )
    await db.delete(org)
    await db.commit()


@router.post(
    "/{org_id}/members",
    response_model=MemberOut,
    status_code=status.HTTP_201_CREATED,
)
async def invite_member(
    org_id: str,
    payload: InviteRequest,
    current_user: CurrentUser,
    db: DBSession,
):
    """Invite a user by email. Requires admin or owner role."""
    member = await _get_membership(db, org_id, current_user.id)
    _require_role(member, OrgRole.OWNER, OrgRole.ADMIN)

    res = await db.execute(select(User).where(User.email == payload.email))
    target = res.scalar_one_or_none()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    if await _get_membership(db, org_id, target.id):
        raise HTTPException(status_code=409, detail="User is already a member")

    new_member = OrganizationMember(
        org_id=org_id, user_id=target.id, role=payload.role
    )
    db.add(new_member)
    log_action(
        db,
        user_id=str(current_user.id),
        action="org.invite",
        resource_type="organization",
        resource_id=org_id,
        detail={"invited_email": payload.email, "role": payload.role},
    )
    await db.commit()
    await db.refresh(new_member)
    return MemberOut(
        user_id=str(target.id),
        email=target.email,
        full_name=target.full_name,
        role=new_member.role,
        joined_at=new_member.joined_at.isoformat(),
    )


@router.patch("/{org_id}/members/{target_user_id}", response_model=MemberOut)
async def update_member_role(
    org_id: str,
    target_user_id: str,
    payload: RoleUpdate,
    current_user: CurrentUser,
    db: DBSession,
):
    """Change a member's role. Requires admin+. Cannot demote the last owner."""
    caller = await _get_membership(db, org_id, current_user.id)
    _require_role(caller, OrgRole.OWNER, OrgRole.ADMIN)

    target_member = await _get_membership(db, org_id, target_user_id)
    if not target_member:
        raise HTTPException(status_code=404, detail="Member not found")

    if target_member.role == OrgRole.OWNER and await _count_owners(db, org_id) <= 1:
        raise HTTPException(
            status_code=400, detail="Cannot demote the last owner"
        )

    target_member.role = payload.role
    log_action(
        db,
        user_id=str(current_user.id),
        action="org.member.update",
        resource_type="organization",
        resource_id=org_id,
        detail={"target_user_id": target_user_id, "new_role": payload.role},
    )
    await db.commit()

    res = await db.execute(select(User).where(User.id == target_user_id))
    u = res.scalar_one()
    return MemberOut(
        user_id=str(u.id),
        email=u.email,
        full_name=u.full_name,
        role=target_member.role,
        joined_at=target_member.joined_at.isoformat(),
    )


@router.delete(
    "/{org_id}/members/{target_user_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def remove_member(
    org_id: str,
    target_user_id: str,
    current_user: CurrentUser,
    db: DBSession,
):
    """Remove a member.  Admin+ can remove others; any member can leave themselves."""
    caller = await _get_membership(db, org_id, current_user.id)
    if not caller:
        raise HTTPException(status_code=403, detail="Not a member of this organization")

    removing_self = str(current_user.id) == target_user_id
    if not removing_self and caller.role not in (OrgRole.OWNER, OrgRole.ADMIN):
        raise HTTPException(status_code=403, detail="Insufficient permissions")

    target_member = await _get_membership(db, org_id, target_user_id)
    if not target_member:
        raise HTTPException(status_code=404, detail="Member not found")

    if target_member.role == OrgRole.OWNER and await _count_owners(db, org_id) <= 1:
        raise HTTPException(
            status_code=400, detail="Cannot remove the last owner"
        )

    await db.delete(target_member)
    log_action(
        db,
        user_id=str(current_user.id),
        action="org.member.remove",
        resource_type="organization",
        resource_id=org_id,
        detail={"removed_user_id": target_user_id},
    )
    await db.commit()
