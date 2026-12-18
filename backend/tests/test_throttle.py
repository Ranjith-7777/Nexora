from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import HTTPException
from redis.exceptions import ConnectionError as RedisConnectionError

from nexora.identity.throttle import DistributedThrottle, LoginThrottle


def test_concurrent_sign_in_attempts_are_bounded():
    throttle = LoginThrottle(attempts=3)

    def attempt(index):
        try:
            throttle.acquire(
                "Customer@example.com" if index % 2 else "customer@example.com"
            )
            return 200
        except HTTPException as error:
            return error.status_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(attempt, range(20)))
    assert results.count(200) == 3
    assert results.count(429) == 17
    assert throttle.acquire("another@example.com")


def test_local_throttle_evicts_oldest_instead_of_global_lockout():
    throttle = LoginThrottle(attempts=2, max_accounts=3)
    for idx in range(6):
        assert throttle.acquire(f"user-{idx}@example.com")
    assert len(throttle.local.entries) == 3


class _FakeRedis:
    def __init__(self):
        self.counts: dict[str, int] = {}

    def eval(self, _script, _numkeys, key, window):
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key], int(window)

    def delete(self, key):
        self.counts.pop(key, None)


class _BrokenRedis:
    def eval(self, *_args):
        raise RedisConnectionError("redis down")

    def delete(self, *_args):
        raise RedisConnectionError("redis down")


def test_distributed_throttle_shares_state_and_fails_closed_on_redis_outage():
    shared = _FakeRedis()
    node_a = DistributedThrottle(
        "login", attempts=2, window_seconds=60, redis_client=shared
    )
    node_b = DistributedThrottle(
        "login", attempts=2, window_seconds=60, redis_client=shared
    )

    key = node_a.acquire("alice@example.com")
    node_b.acquire("ALICE@example.com")
    with pytest.raises(HTTPException) as exc:
        node_a.acquire("alice@example.com")
    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"] == "60"

    node_b.clear(key)
    assert node_a.acquire("alice@example.com")

    # Redis outage must never fail open; local fallback still enforces attempts.
    outage = DistributedThrottle(
        "login", attempts=2, window_seconds=60, redis_client=_BrokenRedis()
    )
    outage.acquire("bob@example.com")
    outage.acquire("bob@example.com")
    with pytest.raises(HTTPException) as exc2:
        outage.acquire("bob@example.com")
    assert exc2.value.status_code == 429
