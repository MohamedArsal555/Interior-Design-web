import os
import secrets
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from fastapi import Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.database.core import IS_SQLITE, get_db
from app.models.entities import User

COOKIE = "designspace_session"
SECRET = os.getenv("JWT_SECRET") or (secrets.token_urlsafe(48) if IS_SQLITE else "")
if len(SECRET) < 32:
    raise RuntimeError("Set JWT_SECRET to a random value of at least 32 characters.")
SECURE_COOKIE = os.getenv("COOKIE_SECURE", "false").lower() == "true"
SESSION_SECONDS = 60 * 60 * 8
ISSUER = "designspace"
hasher = PasswordHasher()
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(32))


def password_matches(encoded, supplied):
    try:
        return hasher.verify(encoded, supplied)
    except (InvalidHashError, VerificationError):
        return False


def set_session(response: Response, user: User):
    expires = datetime.now(timezone.utc) + timedelta(seconds=SESSION_SECONDS)
    token = jwt.encode({"sub": str(user.id), "exp": expires, "iss": ISSUER,
                        "ver": user.session_version}, SECRET, algorithm="HS256")
    response.set_cookie(COOKIE, token, max_age=SESSION_SECONDS, httponly=True,
                        secure=SECURE_COOKIE, samesite="lax", path="/api")


def clear_session(response: Response):
    response.delete_cookie(COOKIE, path="/api", secure=SECURE_COOKIE, httponly=True, samesite="lax")


def current_user(request: Request, db: Session = Depends(get_db)):
    error = HTTPException(401, "Please sign in to continue.")
    token = request.cookies.get(COOKIE)
    if not token:
        raise error
    try:
        claims = jwt.decode(token, SECRET, algorithms=["HS256"], issuer=ISSUER,
                            options={"require": ["sub", "exp", "ver"]})
        user = db.get(User, int(claims["sub"]))
    except (jwt.InvalidTokenError, ValueError):
        raise error from None
    if not user or user.session_version != claims["ver"]:
        raise error
    return user


def admin_user(user: User = Depends(current_user)):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access is required.")
    return user
