import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from nexora.twins import inline
from nexora.twins.inline import InlineTwinWorker
from nexora.twins.models import TwinJob, TwinRevision
from tests.test_marketplace import clients as clients
from tests.test_marketplace import market as market
from tests.test_missions import approved, call


@pytest.mark.anyio
async def test_drain_processes_the_queue_without_a_worker(market, test_engine):
    _mission, path, _purchase = await approved(market, two=False)
    assert (await call(market["buyer1"], "GET", f"{path}/twin"))["status"] == "syncing"

    assert InlineTwinWorker(sessionmaker(test_engine)).drain() > 0

    twin = await call(market["buyer1"], "GET", f"{path}/twin")
    assert twin["status"] == "synchronized"
    with Session(test_engine) as db:
        assert db.scalar(select(func.count(TwinRevision.id))) == 1
        pending = select(func.count(TwinJob.id)).where(TwinJob.status == "pending")
        assert db.scalar(pending) == 0


def test_a_failed_drain_does_not_break_the_request(monkeypatch, test_engine):
    def broken(_db):
        raise RuntimeError("queue unavailable")

    monkeypatch.setattr(inline, "enqueue_clock", broken)
    runner = InlineTwinWorker(sessionmaker(test_engine))

    assert runner.drain() == 0
    assert runner.lock.acquire(blocking=False)


class FakeRequest:
    def __init__(self, method, path, cookies=("nexora_access",)):
        self.method = method
        self.url = type("Url", (), {"path": path})
        self.cookies = dict.fromkeys(cookies, "x")


def test_only_mission_reads_and_successful_changes_trigger_a_drain():
    runner = InlineTwinWorker(None)
    mission = "/api/v1/missions/1/twin"
    assert runner.before(FakeRequest("GET", mission))
    assert not runner.before(FakeRequest("GET", mission, cookies=()))
    assert not runner.before(FakeRequest("GET", "/api/v1/catalog/products"))
    assert runner.after(FakeRequest("PUT", "/api/v1/seller/listings/1"), 200)
    assert not runner.after(FakeRequest("PUT", "/api/v1/seller/listings/1"), 409)
    assert not runner.after(FakeRequest("POST", "/api/v1/auth/refresh"), 200)
