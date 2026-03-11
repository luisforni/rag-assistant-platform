#!/usr/bin/env python3
"""Create (or verify) the Teams Bot service account user in the database.

Run once after the initial DB migration, before the first bot deployment:

    # From the backend container / virtualenv:
    python scripts/create_service_account.py

Required environment variables (read from .env or runtime):
    BOT_SERVICE_EMAIL     Email for the bot user   (default: bot@service.internal)
    BOT_SERVICE_PASSWORD  Password for the bot user (required — no default)

The user is created as a regular (non-superuser) active account.
Its email appears in every audit log entry produced by the Teams Bot,
making bot traffic fully traceable.

Password rotation: update BOT_SERVICE_PASSWORD, re-run this script with
--rotate, then perform a rolling restart of the teams-bot pods so the new
credentials are picked up.

    python scripts/create_service_account.py --rotate
"""

import argparse
import asyncio
import os
import sys
from pathlib import Path

# Allow running from the repo root or the backend directory
sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.security import get_password_hash
from app.models.user import User  # noqa: F401 — ensures Base metadata is populated
from app.models import *  # noqa: F401, F403 — register all models

BOT_EMAIL = os.environ.get("BOT_SERVICE_EMAIL", "bot@service.internal")
BOT_PASSWORD = os.environ.get("BOT_SERVICE_PASSWORD", "")
BOT_FULL_NAME = "Teams Bot Service Account"


async def run(rotate: bool = False) -> None:
    if not BOT_PASSWORD:
        print(
            "ERROR: BOT_SERVICE_PASSWORD is not set.\n"
            "Export it before running this script:\n"
            "  export BOT_SERVICE_PASSWORD='<strong-password>'",
            file=sys.stderr,
        )
        sys.exit(1)

    engine = create_async_engine(settings.DATABASE_URL, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False)

    try:
        async with session_factory() as session:
            result = await session.execute(select(User).where(User.email == BOT_EMAIL))
            existing: User | None = result.scalar_one_or_none()

            if existing and not rotate:
                print(
                    f"✓ Service account already exists — email={BOT_EMAIL}  id={existing.id}\n"
                    "  Use --rotate to update its password."
                )
                return

            if existing and rotate:
                existing.hashed_password = get_password_hash(BOT_PASSWORD)
                await session.commit()
                print(f"✓ Password rotated for service account email={BOT_EMAIL}  id={existing.id}")
                return

            bot_user = User(
                email=BOT_EMAIL,
                full_name=BOT_FULL_NAME,
                hashed_password=get_password_hash(BOT_PASSWORD),
                is_active=True,
                is_superuser=False,
            )
            session.add(bot_user)
            await session.commit()
            await session.refresh(bot_user)
            print(f"✓ Service account created — email={BOT_EMAIL}  id={bot_user.id}")
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--rotate",
        action="store_true",
        help="Update the password of an existing service account instead of creating a new one.",
    )
    args = parser.parse_args()
    asyncio.run(run(rotate=args.rotate))


if __name__ == "__main__":
    main()
