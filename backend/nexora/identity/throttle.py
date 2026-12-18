"""Bound expensive credential checks on each API process."""

from collections import OrderedDict
from hashlib import sha256
from threading import Lock
from time import monotonic

from fastapi import HTTPException


class LoginThrottle:
    def __init__(self, attempts=8, window_seconds=60, max_accounts=10_000):
        self.attempts = attempts
        self.window_seconds = window_seconds
        self.max_accounts = max_accounts
        self.entries = OrderedDict()
        self.lock = Lock()

    def acquire(self, email):
        key = sha256(email.casefold().encode()).digest()
        instant = monotonic()
        with self.lock:
            while self.entries and next(iter(self.entries.values()))[0] <= instant:
                self.entries.popitem(last=False)
            expiry, count = self.entries.get(key, (instant + self.window_seconds, 0))
            if count >= self.attempts or (
                key not in self.entries and len(self.entries) >= self.max_accounts
            ):
                raise HTTPException(
                    429,
                    "Too many sign-in attempts; retry shortly",
                    headers={"Retry-After": str(self.window_seconds)},
                )
            self.entries[key] = expiry, count + 1
        return key

    def clear(self, key):
        with self.lock:
            self.entries.pop(key, None)
