"""Unit tests for app.core.security -- JWT helpers and password hashing."""
from datetime import timedelta

import pytest

from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_token,
    get_password_hash,
    verify_password,
)


# -- Password hashing ----------------------------------------------------------

def test_verify_password_correct():
    hashed = get_password_hash("secret123")
    assert verify_password("secret123", hashed) is True


def test_verify_password_wrong_password():
    hashed = get_password_hash("secret123")
    assert verify_password("wrongpass", hashed) is False


def test_hash_is_salted():
    """bcrypt generates a unique salt each call -- two hashes must differ."""
    h1 = get_password_hash("same_password")
    h2 = get_password_hash("same_password")
    assert h1 != h2


# -- Access token --------------------------------------------------------------

def test_access_token_roundtrip():
    token = create_access_token("user-123")
    payload = decode_token(token, expected_type="access")
    assert payload is not None
    assert payload["sub"] == "user-123"
    assert payload["type"] == "access"


def test_access_token_decode_alias():
    """decode_access_token is a backward-compat alias for decode_token."""
    token = create_access_token("user-alias")
    payload = decode_access_token(token)
    assert payload is not None
    assert payload["sub"] == "user-alias"


# -- Refresh token -------------------------------------------------------------

def test_refresh_token_roundtrip():
    token = create_refresh_token("user-456")
    payload = decode_token(token, expected_type="refresh")
    assert payload is not None
    assert payload["sub"] == "user-456"
    assert payload["type"] == "refresh"


# -- Type mismatch / expiry / garbage ------------------------------------------

def test_decode_token_wrong_type_returns_none():
    """An access token decoded as refresh type should return None."""
    token = create_access_token("user-789")
    assert decode_token(token, expected_type="refresh") is None


def test_decode_refresh_token_as_access_returns_none():
    """A refresh token decoded as access type should return None."""
    token = create_refresh_token("user-abc")
    assert decode_token(token, expected_type="access") is None


def test_decode_token_expired_returns_none():
    """An already-expired token should return None."""
    token = create_access_token("user-exp", expires_delta=timedelta(seconds=-1))
    assert decode_token(token) is None


def test_decode_token_garbage_returns_none():
    assert decode_token("not.a.valid.jwt") is None


def test_decode_token_empty_string_returns_none():
    assert decode_token("") is None
