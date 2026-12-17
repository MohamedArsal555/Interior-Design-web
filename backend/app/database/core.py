import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

BACKEND = Path(__file__).resolve().parents[2]
load_dotenv(BACKEND / ".env")
DATABASE_URL = os.getenv("DATABASE_URL") or f"sqlite:///{BACKEND / 'designspace.sqlite3'}"
IS_SQLITE = DATABASE_URL.startswith("sqlite:")
engine = create_engine(DATABASE_URL, pool_pre_ping=True,
                       connect_args={"check_same_thread": False} if IS_SQLITE else {})


if IS_SQLITE:
    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record):
        connection.execute("PRAGMA foreign_keys=ON")


class Base(DeclarativeBase):
    pass


Session = sessionmaker(bind=engine, expire_on_commit=False)


def get_db():
    with Session() as db:
        yield db
