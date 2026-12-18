from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy import URL, create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker


def database_engine(url: URL, *, statement_timeout_ms: int | None = None) -> Engine:
    options = "-c timezone=UTC"
    if statement_timeout_ms is not None:
        options = f"{options} -c statement_timeout={statement_timeout_ms}"
    return create_engine(
        url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args={"connect_timeout": 5, "options": options},
    )


def get_session(request: Request) -> Iterator[Session]:
    factory: sessionmaker[Session] | None = request.app.state.session_factory
    if factory is None:
        raise HTTPException(503, "Database configuration is unavailable")
    with factory.begin() as session:
        yield session


DatabaseSession = Annotated[Session, Depends(get_session, scope="function")]
