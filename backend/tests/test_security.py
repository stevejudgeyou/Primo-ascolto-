# Revisione di sicurezza (dicembre 2026): racconto cifrato nel database, limite ai tentativi per IP.
import os
import sys
import time
from pathlib import Path

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API
from test_story_api import new_person

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import datacrypt  # noqa: E402
from ratelimit import WINDOW_S, Limiter  # noqa: E402


@pytest.fixture(scope="module")
def mdb():
    c = MongoClient(os.environ["MONGO_URL"])
    yield c[os.environ["DB_NAME"]]
    c.close()


def wait_analysis(h, sid, tries=40):
    for _ in range(tries):
        s = requests.get(f"{API}/sessions/current", headers=h).json()
        if s["analysis"] and s["analysis"]["status"] in ("done", "error"):
            return s
        time.sleep(0.25)
    raise AssertionError("analisi non finita")


class TestStoryEncrypted:
    def test_text_review_and_analysis_sealed_in_db(self, mdb):
        h = new_person("TEST_Cifra")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        secret = "TEST_segreto dormo male e il lavoro mi pesa"
        assert requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": secret, "start_s": 0}, headers=h).status_code == 200
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h).status_code == 200

        # Nel database il testo non si legge
        raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
        assert raw["text_parts"][0]["text"].startswith("enc1:")
        assert "segreto" not in str(raw)

        # Rilettura: modifica di una parte, sempre cifrata
        r = requests.post(f"{API}/sessions/{sid}/review", headers=h)
        assert r.status_code == 200 and r.json()["review"]["parts"][0]["original"] == secret
        r = requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"text": "TEST_segreto corretto"}, headers=h)
        assert r.status_code == 200 and r.json()["text"] == "TEST_segreto corretto" and r.json()["original"] == secret
        raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
        part = raw["review"]["parts"][0]
        assert part["text"].startswith("enc1:") and part["original"].startswith("enc1:")

        # Analisi IA: il risultato è cifrato, l'app lo vede normale
        assert requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h).status_code == 200
        s = wait_analysis(h, sid)
        assert s["analysis"]["status"] == "done"
        raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
        assert isinstance(raw["analysis"]["result"], str) and raw["analysis"]["result"].startswith("enc1:")
        assert "segreto" not in str(raw)

    def test_legacy_plain_story_still_readable_and_gets_sealed(self, mdb):
        h = new_person("TEST_Vecchio")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "TEST_parte", "start_s": 0}, headers=h)
        # Simula un racconto salvato prima della cifratura
        mdb.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"text_parts.0.text": "TEST_in chiaro"}})
        cur = requests.get(f"{API}/sessions/current", headers=h).json()
        assert cur["text_parts"][0]["text"] == "TEST_in chiaro"

        import asyncio

        from pymongo import AsyncMongoClient

        async def run():
            c = AsyncMongoClient(os.environ["MONGO_URL"])
            try:
                return await datacrypt.seal_legacy_sessions(c[os.environ["DB_NAME"]])
            finally:
                await c.close()

        assert asyncio.run(run()) >= 1
        raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
        assert raw["text_parts"][0]["text"].startswith("enc1:")
        assert requests.get(f"{API}/sessions/current", headers=h).json()["text_parts"][0]["text"] == "TEST_in chiaro"


class TestDatacrypt:
    def test_roundtrip_and_idempotent(self):
        s = datacrypt.seal("ciao è")
        assert s.startswith("enc1:") and datacrypt.seal(s) == s and datacrypt.unseal(s) == "ciao è"
        assert datacrypt.unseal("in chiaro") == "in chiaro"
        o = datacrypt.seal_obj({"a": [1, "è"]})
        assert datacrypt.unseal_obj(o) == {"a": [1, "è"]}


class TestLimiter:
    def test_blocks_after_max_and_frees_after_window(self):
        lim = Limiter()
        assert all(lim.hit("ip", 3, now=t) for t in (0, 1, 2))
        assert not lim.hit("ip", 3, now=3)
        assert lim.hit("altro-ip", 3, now=3)  # gli altri indirizzi non sono toccati
        assert lim.hit("ip", 3, now=WINDOW_S + 0.5)
