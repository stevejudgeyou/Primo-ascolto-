# Avviso alla persona quando può scegliere un altro psicologo (reminders.py)
import asyncio
import os
from datetime import datetime, timezone

import requests
from bson import ObjectId
from pymongo import AsyncMongoClient

import admin_psy
from conftest import API
from reminders import remind
from test_change_psychologist import ago, move_messages, psy_email, write
from test_chat import accepted_pair, db
from test_push import assert_generic, new_token, pushes
from test_requests import pause, story_to, verified_psy

today = datetime.now(timezone.utc).replace(minute=0)
DAY, NIGHT = today.replace(hour=11), today.replace(hour=1)


def run(at=DAY):
    async def go():
        client = AsyncMongoClient(os.environ["MONGO_URL"], tz_aware=True)
        try:
            return await remind(client[os.environ["DB_NAME"]], at)
        finally:
            await client.close()

    return asyncio.run(go())


def phone(h):
    t = new_token()
    assert requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h).status_code == 200
    return t


def count(token):
    return len(list(db.fake_push.find({"tokens": token})))


def home(h):
    return requests.get(f"{API}/persons/me", headers=h).json()["request"]


def expire(sid):
    db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.chosen_at": ago(49), "match.expires_at": ago(1)}})


def test_expired_request_one_generic_notice_only_by_day():
    ph, pid = verified_psy()
    try:
        h, sid, _ = story_to(pid)
        t = phone(h)
        run()
        assert count(t) == 0 and home(h) == {"status": "pending", "can_change": False, "booking": None}
        expire(sid)
        run(NIGHT)
        # il server di prova ha lo stesso controllo in sottofondo: qui conta che non ne arrivino due
        for _ in range(3):
            run()
        got = pushes(t, 1)
        assert [d["notice"] for d in got] == ["person_update"]
        assert_generic(got)
        assert home(h) == {"status": "expired", "can_change": True, "booking": None}
    finally:
        pause(ph)


def test_night_sends_nothing():
    assert run(NIGHT) == 0


def test_accepted_without_reply():
    ph, h, sid = accepted_pair()
    try:
        write(h, sid)
        t = phone(h)
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.chosen_at": ago(60)}})
        run()
        assert count(t) == 0 and home(h)["can_change"] is False
        move_messages(sid, "person", 49)
        run()
        run()
        assert len(pushes(t, 1)) == 1 and home(h) == {"status": "accepted", "can_change": True, "booking": None}
        # risponde, poi sparisce di nuovo: è un caso nuovo, quindi un avviso nuovo
        requests.post(f"{API}/psy/requests/{sid}/chat", json={"text": "Eccomi."}, headers=ph)
        assert len(pushes(t, 2)) == 2
        move_messages(sid, "person", 80)
        move_messages(sid, "psy", 70)
        run()
        assert count(t) == 2 and home(h)["can_change"] is False
        write(h, sid, "Ci sei?")
        db.messages.update_one({"session_id": sid, "sender": "person", "created_at": {"$gt": ago(1)}},
                               {"$set": {"created_at": ago(50)}})
        run()
        run()
        assert len(pushes(t, 3)) == 3
    finally:
        pause(ph)


def test_psychologist_no_longer_available():
    ph, pid = verified_psy()
    try:
        h, sid, _ = story_to(pid)
        t = phone(h)
        admin_psy.main(["x", "revoca", psy_email(pid)])
        run()
        run()
        assert len(pushes(t, 1)) == 1 and home(h)["can_change"] is True
    finally:
        pause(ph)


def test_home_without_request():
    from test_story_api import new_person

    assert home(new_person("TEST_Home")) is None
