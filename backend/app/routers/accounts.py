from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.database.core import get_db
from app.models.entities import User
from app.schemas.inputs import Credentials, PasswordChange, Profile, Registration
from app.services.auth import DUMMY_HASH, clear_session, current_user, hasher, password_matches, set_session
from app.services.records import commit, public, record

router = APIRouter(prefix="/auth", tags=["Accounts"])


@router.post("/register", status_code=201)
def register(data: Registration, response: Response, db: Session = Depends(get_db)):
    user = User(name=data.name, email=data.email.lower(), password_hash=hasher.hash(data.password), role=data.role)
    db.add(user)
    commit(db, "An account already uses that email.")
    set_session(response, user)
    return public(user)


@router.post("/login")
def login(data: Credentials, response: Response, db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if not password_matches(user.password_hash if user else DUMMY_HASH, data.password) or not user:
        raise HTTPException(401, "Email or password is incorrect.")
    if hasher.check_needs_rehash(user.password_hash):
        user.password_hash = hasher.hash(data.password)
    record(db, user.id, "Signed in")
    commit(db)
    set_session(response, user)
    return public(user)


@router.post("/logout", status_code=204)
def logout(response: Response):
    clear_session(response)


@router.get("/me")
def profile(user: User = Depends(current_user)):
    return public(user)


@router.patch("/me")
def edit_profile(data: Profile, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.name = data.name
    commit(db)
    return public(user)


@router.put("/password", status_code=204)
def change_password(data: PasswordChange, response: Response, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    if not password_matches(user.password_hash, data.current_password):
        raise HTTPException(400, "The current password is incorrect.")
    result = db.execute(update(User).where(User.id == user.id, User.session_version == user.session_version)
                        .values(password_hash=hasher.hash(data.new_password),
                                session_version=User.session_version + 1))
    if result.rowcount != 1:
        raise HTTPException(409, "Your password changed. Sign in again.")
    commit(db)
    db.refresh(user)
    set_session(response, user)
