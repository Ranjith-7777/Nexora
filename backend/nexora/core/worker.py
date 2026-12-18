"""Shared lifecycle helpers for standalone background workers."""

import logging
import signal
from pathlib import Path
from threading import Event, current_thread, main_thread

logger = logging.getLogger(__name__)


def install_signal_handlers(stop_event: Event, name: str) -> None:
    if current_thread() is not main_thread():
        return

    def request_stop(signum, _frame):
        logger.info("Received signal %s; shutting down %s", signum, name)
        stop_event.set()

    signal.signal(signal.SIGTERM, request_stop)
    signal.signal(signal.SIGINT, request_stop)


def touch_heartbeat(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.touch()
