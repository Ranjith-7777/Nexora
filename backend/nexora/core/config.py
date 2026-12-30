from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL, make_url
from sqlalchemy.exc import ArgumentError


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="NEXORA_", hide_input_in_errors=True)

    environment: Literal["development", "test", "production"] = "development"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    database_url: SecretStr | None = None
    db_host: str = "localhost"
    db_port: Annotated[int, Field(ge=1, le=65535)] = 5432
    db_name: str = "nexora"
    db_user: str = "nexora"
    db_password: SecretStr | None = None
    public_origin: str = "http://127.0.0.1:5173"
    access_seconds: Annotated[int, Field(ge=1, le=900)] = 600
    session_seconds: Annotated[int, Field(ge=60, le=604800)] = 604800
    intelligence_enabled: bool = False
    clip_model: str = "ViT-B-32-quickgelu"
    clip_checkpoint: str = "openai"
    intelligence_cache: Path = Path(".model-cache")
    catalogue_images: Path = Path("frontend/public/demo")
    inference_device: Literal["cpu", "cuda"] = "cpu"
    inference_threads: Annotated[int, Field(ge=1, le=16)] = 4
    redis_url: SecretStr | None = None
    metrics_token: SecretStr | None = None
    # Runs the twin queue inside API requests, for hosts without a worker process.
    inline_twin_worker: bool = False
    json_byte_limit: Annotated[int, Field(ge=10_000, le=10_000_000)] = 1_000_000
    image_byte_limit: Annotated[int, Field(ge=100_000, le=8_000_000)] = 8_000_000
    image_pixel_limit: Annotated[int, Field(ge=100_000, le=12_000_000)] = 12_000_000

    @model_validator(mode="after")
    def validate_connection_settings(self) -> "Settings":
        origin = urlsplit(self.public_origin)
        if (
            origin.scheme not in {"http", "https"}
            or not origin.hostname
            or origin.username is not None
            or self.public_origin != f"{origin.scheme}://{origin.netloc}"
        ):
            raise ValueError("public_origin must be one HTTP(S) origin without a path")
        if self.environment == "production" and (
            not self.secure_cookies or self.db_url is None
        ):
            raise ValueError(
                "Production requires an HTTPS origin and database credentials"
            )
        if self.database_url and self.db_url.drivername != "postgresql+psycopg":
            raise ValueError("database_url must use the postgresql+psycopg driver")
        if self.redis_url:
            redis_parts = urlsplit(self.redis_url.get_secret_value())
            if (
                redis_parts.scheme not in {"redis", "rediss"}
                or not redis_parts.hostname
            ):
                raise ValueError("redis_url must use redis:// or rediss://")
        return self

    @property
    def secure_cookies(self) -> bool:
        return self.public_origin.startswith("https://")

    @property
    def db_url(self) -> URL | None:
        if self.database_url:
            try:
                return make_url(self.database_url.get_secret_value())
            except ArgumentError:
                raise ValueError("database_url is malformed") from None
        if self.db_password:
            return URL.create(
                "postgresql+psycopg",
                self.db_user,
                self.db_password.get_secret_value(),
                self.db_host,
                self.db_port,
                self.db_name,
            )
        return None
