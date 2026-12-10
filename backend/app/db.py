from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from .config import env

is_sqlite = env.database_url.startswith("sqlite")
engine = create_engine(
    env.database_url,
    connect_args={"check_same_thread": False} if is_sqlite else {},
    pool_pre_ping=True,
    **({} if is_sqlite else {"pool_recycle": 300}),
)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def get_db():
    with SessionLocal() as db:
        yield db
