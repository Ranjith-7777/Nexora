import os
from pathlib import Path
from uuid import uuid4

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, make_url, text


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture(scope="session")
def test_url():
    raw_url = os.environ.get("NEXORA_TEST_DATABASE_URL")
    if not raw_url:
        pytest.skip("Use infra/test-backend.ps1 to start isolated PostgreSQL")
    url = make_url(raw_url)
    if url.drivername != "postgresql+psycopg" or url.database != "nexora_test":
        pytest.fail(
            "Integration tests require a dedicated nexora_test PostgreSQL database"
        )
    return url


@pytest.fixture
def test_engine(test_url):
    schema = f"test_{uuid4().hex}"
    control = create_engine(test_url, connect_args={"connect_timeout": 5})
    engine = create_engine(
        test_url, connect_args={"options": f"-c search_path={schema} -c timezone=UTC"}
    )
    with control.begin() as connection:
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        yield engine
    finally:
        engine.dispose()
        with control.begin() as connection:
            connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        control.dispose()


def alembic_config(connection):
    config = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    config.attributes["connection"] = connection
    return config
