from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordRequestForm
import jwt
from sqlalchemy.orm import Session

from app.api.deps import get_current_active_user
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import rate_limit_dependency
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.schemas.token import RefreshTokenRequest, Token
from app.schemas.user import UserCreate, UserLogin, UserResponse

router = APIRouter()


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register a new user account",
    dependencies=[Depends(rate_limit_dependency("auth_register", "RATE_LIMIT_AUTH_REGISTER"))],
)
def register(user_in: UserCreate, db: Session = Depends(get_db)):
    """
    Register a new user account with Argon2id password hashing.
    """
    normalized_email = user_in.email.lower().strip()
    existing_user = db.query(User).filter(User.email == normalized_email).first()
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A user with this email already exists",
        )

    db_user = User(
        email=normalized_email,
        full_name=user_in.full_name.strip(),
        hashed_password=hash_password(user_in.password),
        is_active=True,
        is_verified=False,
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user


def _authenticate_and_issue_tokens(
    email: str,
    password: str,
    db: Session,
) -> Token:
    """
    Authenticate user credentials and issue access & hashed-persisted refresh tokens.
    Shared by both JSON /login and OAuth2 form-encoded /token endpoints.
    """
    normalized_email = email.lower().strip()
    user = db.query(User).filter(User.email == normalized_email).first()

    if not user or not verify_password(password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user account",
        )

    access_token = create_access_token(subject=user.id)
    refresh_token_str, refresh_expires_at = create_refresh_token(subject=user.id)

    # Store SHA-256 hash of refresh token instead of raw token
    hashed_token = hash_refresh_token(refresh_token_str)

    db_refresh_token = RefreshToken(
        user_id=user.id,
        token=hashed_token,
        expires_at=refresh_expires_at.replace(tzinfo=None),
        revoked=False,
    )
    db.add(db_refresh_token)
    db.commit()

    return Token(
        access_token=access_token,
        refresh_token=refresh_token_str,
        token_type="bearer",
    )


@router.post(
    "/login",
    response_model=Token,
    summary="Authenticate user and return access & refresh tokens",
    dependencies=[Depends(rate_limit_dependency("auth_login", "RATE_LIMIT_AUTH_LOGIN"))],
)
def login(credentials: UserLogin, db: Session = Depends(get_db)):
    """
    Authenticate user credentials, returning a short-lived access token
    and a managed refresh token.
    """
    return _authenticate_and_issue_tokens(
        email=credentials.email,
        password=credentials.password,
        db=db,
    )


@router.post(
    "/token",
    response_model=Token,
    summary="OAuth2 password flow token login for Swagger UI",
    dependencies=[Depends(rate_limit_dependency("auth_token", "RATE_LIMIT_AUTH_TOKEN"))],
)
def login_for_access_token(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    """
    Authenticate OAuth2 form-encoded credentials (`username` treated as email)
    for Swagger UI authorization, returning the standard Token response.
    """
    return _authenticate_and_issue_tokens(
        email=form_data.username,
        password=form_data.password,
        db=db,
    )


@router.post(
    "/refresh",
    response_model=Token,
    summary="Rotate refresh token and issue fresh access token",
    dependencies=[Depends(rate_limit_dependency("auth_refresh", "RATE_LIMIT_AUTH_REFRESH"))],
)
def refresh_token(token_in: RefreshTokenRequest, db: Session = Depends(get_db)):
    """
    Validate and atomically rotate a refresh token, issuing a fresh access token.
    Detects reuse of revoked tokens and revokes all active sessions for that user on reuse attempt.
    """
    unauthorized_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired refresh token",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        payload = decode_token(token_in.refresh_token)
        user_id_str: str = payload.get("sub")
        token_type: str = payload.get("type")
        if user_id_str is None or token_type != "refresh":
            raise unauthorized_exception
        user_id = int(user_id_str)
    except jwt.PyJWTError:
        raise unauthorized_exception

    # Compute SHA-256 hash for database lookup
    token_hash = hash_refresh_token(token_in.refresh_token)

    # Check if the token exists in the database
    db_token = (
        db.query(RefreshToken)
        .filter(RefreshToken.token == token_hash)
        .first()
    )

    if not db_token:
        raise unauthorized_exception

    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # REUSE DETECTION & ROTATION GRACE PERIOD (RFC 6819 BCP):
    # If the token is already revoked, check whether it was revoked recently within the
    # rotation grace period (concurrent race burst). If outside the grace period, treat
    # as a genuine replay attack and invalidate all active sessions for this user.
    if db_token.revoked:
        grace_period_seconds = getattr(
            settings, "REFRESH_TOKEN_ROTATION_GRACE_PERIOD_SECONDS", 10
        )
        is_concurrent_race = False
        if db_token.revoked_at is not None:
            elapsed = (now - db_token.revoked_at).total_seconds()
            if elapsed <= grace_period_seconds:
                is_concurrent_race = True

        if not is_concurrent_race:
            # Genuine subsequent replay attack of a revoked token:
            # Invalidate all active sessions for this user account (OAuth 2.0 BCP)
            db.query(RefreshToken).filter(
                RefreshToken.user_id == user_id,
                RefreshToken.revoked == False,  # noqa: E712
            ).update({"revoked": True, "revoked_at": now})
            db.commit()

        # Both losing concurrent requests and replays fail with 401
        raise unauthorized_exception

    # Check expiration
    if db_token.expires_at < now:
        db_token.revoked = True
        db_token.revoked_at = now
        db.commit()
        raise unauthorized_exception

    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        raise unauthorized_exception

    # ATOMIC ROTATION:
    # Use a conditional database update that only revokes a token if it is currently active.
    # Check affected rows to prevent concurrent race conditions from rotating twice.
    rows_updated = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.id == db_token.id,
            RefreshToken.revoked == False,  # noqa: E712
        )
        .update({"revoked": True, "revoked_at": now})
    )
    db.commit()

    if rows_updated == 0:
        # A concurrent request raced and won the rotation!
        # Reject this losing concurrent attempt with 401 without wiping out the winner's new token
        raise unauthorized_exception

    # Issue fresh access token and fresh refresh token
    new_access_token = create_access_token(subject=user.id)
    new_refresh_token_str, new_refresh_expires_at = create_refresh_token(
        subject=user.id
    )

    # Store SHA-256 hash of new refresh token
    new_hashed_token = hash_refresh_token(new_refresh_token_str)
    new_db_refresh_token = RefreshToken(
        user_id=user.id,
        token=new_hashed_token,
        expires_at=new_refresh_expires_at.replace(tzinfo=None),
        revoked=False,
    )
    db.add(new_db_refresh_token)
    db.commit()

    return Token(
        access_token=new_access_token,
        refresh_token=new_refresh_token_str,
        token_type="bearer",
    )


@router.get(
    "/me",
    response_model=UserResponse,
    summary="Retrieve current authenticated user profile",
)
def read_current_user(current_user: User = Depends(get_current_active_user)):
    """
    Return the profile of the currently authenticated active user.
    """
    return current_user


@router.post(
    "/logout",
    status_code=status.HTTP_200_OK,
    summary="Invalidate active user session / refresh token",
)
def logout(
    token_in: Optional[RefreshTokenRequest] = None,
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    """
    Revoke refresh tokens to terminate the user session.
    Hashes incoming refresh token before database lookup if provided.
    """
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if token_in and token_in.refresh_token:
        # Revoke the specific token session using SHA-256 hash
        token_hash = hash_refresh_token(token_in.refresh_token)
        db.query(RefreshToken).filter(
            RefreshToken.token == token_hash,
            RefreshToken.user_id == current_user.id,
            RefreshToken.revoked == False,  # noqa: E712
        ).update({"revoked": True, "revoked_at": now})
    else:
        # Revoke all active refresh tokens for the user
        db.query(RefreshToken).filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.revoked == False,  # noqa: E712
        ).update({"revoked": True, "revoked_at": now})

    db.commit()
    return {"message": "Logged out successfully"}


# ---------------------------------------------------------------------------
# Forgot Password & Password Reset (Part 4 §12)
# ---------------------------------------------------------------------------
import secrets as _secrets
from pydantic import BaseModel as _BaseModel, Field as _Field

_RESET_CODES: dict[str, tuple[str, datetime]] = {}


class ForgotPasswordRequest(_BaseModel):
    email: str = _Field(..., min_length=3, max_length=255)


class ResetPasswordRequest(_BaseModel):
    email: str = _Field(..., min_length=3, max_length=255)
    code: str = _Field(..., min_length=6, max_length=6)
    new_password: str = _Field(..., min_length=8, max_length=128)


import json as _json
import os as _os
import urllib.request as _urllib_request


def _send_brevo_reset_email(to_email: str, code: str) -> bool:
    api_key = (_os.environ.get("BREVO_API_KEY") or "").strip()
    sender_email = (_os.environ.get("BREVO_SENDER_EMAIL") or "").strip()
    if not api_key or not sender_email:
        return False
    payload = _json.dumps({
        "sender": {"name": "LifeOS", "email": sender_email},
        "to": [{"email": to_email}],
        "subject": "Your LifeOS Password Reset Code",
        "htmlContent": (
            "<div style='font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;'>"
            "<h2 style='margin:0 0 12px;color:#111214;'>Reset your LifeOS password</h2>"
            "<p style='color:#4b5563;font-size:15px;'>Use this 6-digit code to reset your password. "
            "It expires in 15 minutes.</p>"
            f"<div style='font-size:28px;font-weight:700;letter-spacing:6px;padding:16px 20px;"
            f"background:#f3f4f6;border-radius:12px;text-align:center;color:#111214;margin:20px 0;'>{code}</div>"
            "<p style='color:#6b7280;font-size:13px;'>If you didn't request this, you can safely ignore this email.</p>"
            "</div>"
        ),
    }).encode("utf-8")
    req = _urllib_request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=payload,
        method="POST",
        headers={
            "api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with _urllib_request.urlopen(req, timeout=8.0) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user:
        return {
            "message": "If an account exists for this email, a 6-digit reset code has been sent."
        }
    code = f"{_secrets.randbelow(1000000):06d}"
    expires_at = datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(minutes=15)
    _RESET_CODES[email] = (code, expires_at)
    emailed = _send_brevo_reset_email(email, code)
    if emailed:
        return {
            "message": "We sent a 6-digit reset code to your email. It expires in 15 minutes.",
            "email_sent": True,
        }
    return {
        "message": "A 6-digit reset code has been generated. It expires in 15 minutes.",
        "reset_code": code,
        "email_sent": False,
    }


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    record = _RESET_CODES.get(email)
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    if not record or record[0] != payload.code.strip() or record[1] < now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset code.",
        )
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Account not found.",
        )
    user.hashed_password = get_password_hash(payload.new_password)
    db.query(RefreshToken).filter(
        RefreshToken.user_id == user.id,
        RefreshToken.revoked == False,  # noqa: E712
    ).update({"revoked": True, "revoked_at": now})
    db.commit()
    _RESET_CODES.pop(email, None)
    return {"message": "Password updated successfully. You can now sign in."}
