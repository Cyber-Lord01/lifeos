import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Optional, Tuple

import argon2
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
import jwt

from app.core.config import STRICT_ENVIRONMENTS, settings

# Argon2id password hasher (RFC 9106 recommended profile)
_pwd_hasher = PasswordHasher()


def _require_signing_secret() -> str:
    """
    Return the active JWT signing secret, failing closed in strict environments
    if SECRET_KEY is unset, weak, or uses a development placeholder.
    """
    secret = settings.SECRET_KEY
    if settings.ENVIRONMENT in STRICT_ENVIRONMENTS or settings.is_strict_env:
        settings._validate_production_secret(secret)
    if not secret:
        raise RuntimeError("CRITICAL: SECRET_KEY is required for JWT signing and verification.")
    return secret


def hash_password(password: str) -> str:
    """
    Hash a plaintext password using Argon2id.
    """
    return _pwd_hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify a plaintext password against an Argon2id hash.
    Returns True if valid, False otherwise.
    """
    try:
        return _pwd_hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def hash_refresh_token(token: str) -> str:
    """
    Compute a SHA-256 hexadecimal digest of a refresh token for secure database storage and lookup.
    Prevents storage of raw JWT strings in the database.
    """
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_access_token(
    subject: Any,
    expires_delta: Optional[timedelta] = None,
) -> str:
    """
    Generate a short-lived JWT access token.
    """
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES
        )

    to_encode = {
        "sub": str(subject),
        "type": "access",
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    return jwt.encode(to_encode, _require_signing_secret(), algorithm=settings.ALGORITHM)


def create_refresh_token(
    subject: Any,
    expires_delta: Optional[timedelta] = None,
) -> Tuple[str, datetime]:
    """
    Generate a long-lived JWT refresh token with unique jti.
    Returns (token_string, expire_datetime).
    """
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            days=settings.REFRESH_TOKEN_EXPIRE_DAYS
        )

    to_encode = {
        "sub": str(subject),
        "type": "refresh",
        "jti": str(uuid.uuid4()),
        "exp": expire,
        "iat": datetime.now(timezone.utc),
    }
    token_str = jwt.encode(
        to_encode, _require_signing_secret(), algorithm=settings.ALGORITHM
    )
    return token_str, expire


def decode_token(token: str) -> dict:
    """
    Decode and validate a JWT token using configured secret and algorithm.
    Raises jwt.PyJWTError on invalid / expired signature.
    """
    return jwt.decode(
        token,
        _require_signing_secret(),
        algorithms=[settings.ALGORITHM],
    )
