from concurrent.futures import ThreadPoolExecutor

from fastapi import HTTPException

from nexora.identity.throttle import LoginThrottle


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
