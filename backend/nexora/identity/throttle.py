"""Distributed and bounded per-process rate limiting."""

import logging
from collections import OrderedDict
from hashlib import sha256
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request
from redis import Redis
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

_INCR_WITH_EXPIRE = """
local current = redis.call('INCR', KEYS[1])
if current == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call('TTL', KEYS[1])
return {current, ttl}
"""


def client_ip(request: Request) -> str:
    forwarded = (
        request.headers.get("x-real-ip")
        or request.headers.get("x-forwarded-for", "").split(",", 1)[0].strip()
    )
    if forwarded:
        return forwarded
    return request.client.host if request.client else "unknown"


class LocalThrottle:
    """Bounded in-memory sliding-window throttle with LRU eviction."""

    def __init__(
        self,
        attempts: int = 8,
        window_seconds: int = 60,
        max_entries: int = 10_000,
        message: str = "Too many requests; retry shortly",
    ):
        self.attempts = attempts
        self.window_seconds = window_seconds
        self.max_entries = max_entries
        self.message = message
        self.entries: OrderedDict[bytes, tuple[float, int]] = OrderedDict()
        self.lock = Lock()

    def _digest(self, identifier: str) -> bytes:
        return sha256(identifier.casefold().encode()).digest()

    def acquire(self, identifier: str) -> bytes:
        key = self._digest(identifier)
        instant = monotonic()
        with self.lock:
            while self.entries and next(iter(self.entries.values()))[0] <= instant:
                self.entries.popitem(last=False)
            expiry, count = self.entries.get(key, (instant + self.window_seconds, 0))
            if expiry <= instant:
                expiry, count = instant + self.window_seconds, 0
            if count >= self.attempts:
                retry_after = max(1, int(expiry - instant))
                raise HTTPException(
                    429,
                    self.message,
                    headers={"Retry-After": str(retry_after)},
                )
            if key not in self.entries and len(self.entries) >= self.max_entries:
                self.entries.popitem(last=False)
            self.entries[key] = expiry, count + 1
            self.entries.move_to_end(key)
        return key

    def clear(self, key: bytes) -> None:
        with self.lock:
            self.entries.pop(key, None)


class DistributedThrottle:
    """Redis-backed throttle with fail-safe bounded local fallback."""

    def __init__(
        self,
        namespace: str,
        *,
        attempts: int = 8,
        window_seconds: int = 60,
        max_entries: int = 10_000,
        message: str = "Too many requests; retry shortly",
        redis_client: Redis | None = None,
    ):
        self.namespace = namespace
        self.attempts = attempts
        self.window_seconds = window_seconds
        self.message = message
        self.redis = redis_client
        self.local = LocalThrottle(
            attempts=attempts,
            window_seconds=window_seconds,
            max_entries=max_entries,
            message=message,
        )

    def _redis_key(self, digest: bytes) -> str:
        return f"nexora:throttle:{self.namespace}:{digest.hex()}"

    def acquire(self, identifier: str) -> bytes:
        digest = self.local._digest(identifier)
        if self.redis is not None:
            try:
                count, ttl = self.redis.eval(
                    _INCR_WITH_EXPIRE, 1, self._redis_key(digest), self.window_seconds
                )
                if int(count) > self.attempts:
                    retry_after = max(
                        1, int(ttl) if int(ttl) > 0 else self.window_seconds
                    )
                    raise HTTPException(
                        429,
                        self.message,
                        headers={"Retry-After": str(retry_after)},
                    )
                return digest
            except RedisError as error:
                logger.warning(
                    "Redis throttle unavailable (%s); falling back to local throttle",
                    type(error).__name__,
                )
        return self.local.acquire(identifier)

    def clear(self, key: bytes) -> None:
        self.local.clear(key)
        if self.redis is not None:
            try:
                self.redis.delete(self._redis_key(key))
            except RedisError as error:
                logger.warning("Redis throttle clear failed (%s)", type(error).__name__)


class LoginThrottle(DistributedThrottle):
    def __init__(
        self,
        attempts: int = 8,
        window_seconds: int = 60,
        max_accounts: int = 10_000,
        redis_client: Redis | None = None,
    ):
        super().__init__(
            "login",
            attempts=attempts,
            window_seconds=window_seconds,
            max_entries=max_accounts,
            message="Too many sign-in attempts; retry shortly",
            redis_client=redis_client,
        )


def build_redis_client(redis_url: str | None) -> Redis | None:
    if not redis_url:
        return None
    return Redis.from_url(
        redis_url,
        socket_connect_timeout=1.0,
        socket_timeout=1.0,
        decode_responses=False,
    )
