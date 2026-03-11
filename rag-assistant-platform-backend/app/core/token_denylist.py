"""Redis-backed JWT denylist for token revocation.

Strategy
--------
Each JWT now carries a ``jti`` (JWT ID) claim — a UUID generated at creation
time.  When a token is revoked (logout, token rotation on refresh), its JTI is
stored in Redis with a TTL equal to the token's remaining valid lifetime.
Once the token would have expired naturally the key is evicted automatically,
so the denylist never accumulates stale entries.

Fail-open policy
----------------
If Redis is unreachable, ``is_revoked`` returns ``False`` rather than blocking
all authenticated requests.  Errors are logged so ops teams can react.
This is the safest trade-off for availability; tighten to fail-closed if
your threat model requires it.
"""

import logging
from datetime import datetime, timezone

import redis.asyncio as aioredis

from app.core.config import settings

logger = logging.getLogger(__name__)

_redis_client: aioredis.Redis | None = None


def _get_redis() -> aioredis.Redis:
    global _redis_client  # noqa: PLW0603
    if _redis_client is None:
        _redis_client = aioredis.from_url(
            settings.REDIS_URL,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=2,
        )
    return _redis_client


def _key(jti: str) -> str:
    return f"token:revoked:{jti}"


async def revoke(jti: str, exp: int) -> None:
    """Add a token JTI to the denylist until it would have expired naturally.

    Parameters
    ----------
    jti:
        The ``jti`` claim from the JWT payload.
    exp:
        The ``exp`` claim (Unix timestamp in seconds) from the JWT payload.
    """
    now = int(datetime.now(timezone.utc).timestamp())
    ttl = max(exp - now, 1)  # remaining seconds; floor at 1 so setex doesn't error
    try:
        await _get_redis().setex(_key(jti), ttl, "1")
    except Exception:  # noqa: BLE001
        logger.exception("token_denylist.revoke failed for jti=%s", jti)


async def is_revoked(jti: str) -> bool:
    """Return ``True`` if the JTI has been revoked, ``False`` otherwise.

    Fails open (returns ``False``) when Redis is unavailable.
    """
    try:
        return await _get_redis().exists(_key(jti)) == 1
    except Exception:  # noqa: BLE001
        logger.warning("token_denylist.is_revoked failed for jti=%s — failing open", jti)
        return False
