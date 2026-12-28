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
from test_chat import IDENTITY
from test_requests import THEME, pause, story_to, verified_psy
from test_story_api import new_person

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import datacrypt  # noqa: E402
from ratelimit import WINDOW_S, Limiter, client_ip, per_ip  # noqa: E402
from story import AI_TRIES  # noqa: E402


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


def seal_all():
    import asyncio

    from pymongo import AsyncMongoClient

    async def run():
        c = AsyncMongoClient(os.environ["MONGO_URL"])
        try:
            return await datacrypt.seal_legacy_sessions(c[os.environ["DB_NAME"]])
        finally:
            await c.close()

    return asyncio.run(run())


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

        assert seal_all() >= 1
        raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
        assert raw["text_parts"][0]["text"].startswith("enc1:")
        assert requests.get(f"{API}/sessions/current", headers=h).json()["text_parts"][0]["text"] == "TEST_in chiaro"


class TestThemesAndRiskEncrypted:
    def test_themes_reasons_and_risk_kind_sealed(self, mdb):
        """Nel database non si legge di cosa vuole parlare la persona, né che tipo di pericolo è stato trovato."""
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid, parts=("Voglio morire.", "Dormo male."))
            requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            r = requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Voglio farla finita", "share_identity": True}, headers=h)
            assert r.json()["risk"] is True

            raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
            assert datacrypt.is_sealed(raw["choices"]["themes"])
            for p in raw["match"]["proposals"]:
                assert datacrypt.is_sealed(p["shared_themes"]) and datacrypt.is_sealed(p["reasons"])
            assert raw["risk_flags"] and all(datacrypt.is_sealed(c) for f in raw["risk_flags"] for c in f["categories"])
            assert "suicidio" not in str(raw)
            msg = mdb.messages.find_one({"session_id": sid})
            assert msg["risk"] and all(datacrypt.is_sealed(x) for x in msg["risk"])

            # chi deve leggerli li legge come prima
            s = requests.get(f"{API}/sessions/current", headers=h).json()
            assert s["choices"]["themes"] == [THEME] and s["match"]["proposals"][0]["shared_themes"] == [THEME]
            d = requests.get(f"{API}/psy/requests/{sid}", headers=ph).json()
            assert d["themes"] == [THEME] and d["risk"]["keywords"] == ["suicidio"]
            mine = [x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid]
            assert mine[0]["unread_risk"] is True and mine[0]["priority"] is True

            # dati salvati prima di questa modifica: leggibili, e il controllo notturno li cifra
            mdb.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"choices.themes": [THEME], "risk_flags.0.categories": ["suicidio"]}})
            mdb.messages.update_one({"_id": msg["_id"]}, {"$set": {"risk": ["suicidio"]}})
            assert requests.get(f"{API}/sessions/current", headers=h).json()["choices"]["themes"] == [THEME]
            seal_all()
            raw = mdb.sessions.find_one({"_id": ObjectId(sid)})
            assert datacrypt.is_sealed(raw["choices"]["themes"]) and "suicidio" not in str(raw)
            assert "suicidio" not in str(mdb.messages.find_one({"_id": msg["_id"]}))
            assert requests.get(f"{API}/psy/requests/{sid}", headers=ph).json()["risk"]["keywords"] == ["suicidio"]
        finally:
            pause(ph)


class TestDatacrypt:
    def test_roundtrip(self):
        s = datacrypt.seal("ciao è")
        assert datacrypt.is_sealed(s) and datacrypt.unseal(s) == "ciao è"
        assert datacrypt.unseal("in chiaro") == "in chiaro"
        o = datacrypt.seal_obj({"a": [1, "è"]})
        assert datacrypt.unseal_obj(o) == {"a": [1, "è"]}


    def test_text_that_looks_sealed_is_sealed_anyway(self):
        for text in ("enc1:", "enc1: dormo male", "enc1:gAAAAA" + "x" * 200, datacrypt.seal("già cifrato")):
            s = datacrypt.seal(text)
            assert s != text and datacrypt.is_sealed(s) and datacrypt.unseal(s) == text
        assert datacrypt.unseal("enc1: scritto prima della correzione") == "enc1: scritto prima della correzione"


class TestTextWithOurPrefix:
    """Chi scrive "enc1:" nel racconto non deve bloccare né il suo account né la cancellazione dei dati degli altri."""

    def test_story_correction_and_account_deletion(self, mdb):
        h = new_person("TEST_Prefisso")
        text = "enc1: dormo male"
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": text, "start_s": 0}, headers=h)
        assert "dormo" not in str(mdb.sessions.find_one({"_id": ObjectId(sid)}))
        assert requests.get(f"{API}/sessions/current", headers=h).json()["text_parts"][0]["text"] == text
        requests.post(f"{API}/sessions/{sid}/finish", headers=h)
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        r = requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"text": "enc1:altro"}, headers=h)
        assert r.status_code == 200 and r.json()["text"] == "enc1:altro" and r.json()["original"] == text
        assert "altro" not in str(mdb.sessions.find_one({"_id": ObjectId(sid)}))

        # Rimasto in chiaro da prima della correzione: si legge, e il controllo notturno lo cifra
        mdb.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"review.parts.0.text": "enc1:altro"}})
        assert requests.get(f"{API}/sessions/current", headers=h).json()["review"]["parts"][0]["text"] == "enc1:altro"
        seal_all()
        assert "altro" not in str(mdb.sessions.find_one({"_id": ObjectId(sid)}))
        assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
        assert not mdb.sessions.find_one({"_id": ObjectId(sid)})


class TestNewAccountsLimit:
    def test_stricter_limit(self, monkeypatch):
        import asyncio

        from fastapi import HTTPException
        from starlette.requests import Request

        def call(check, ip):
            return asyncio.run(check(Request({"type": "http", "headers": [], "client": (ip, 1)})))

        monkeypatch.setenv("RATE_LIMIT_PER_IP", "30")
        check = per_ip("TEST_stretto", 3)
        for _ in range(3):
            call(check, "203.0.113.7")
        with pytest.raises(HTTPException) as e:
            call(check, "203.0.113.7")
        assert e.value.status_code == 429
        call(check, "203.0.113.8")  # un'altra connessione non è toccata
        monkeypatch.setenv("RATE_LIMIT_PER_IP", "0")
        call(check, "203.0.113.7")  # 0 = spento, per i test


class TestAiTries:
    def test_transcription_and_analysis_have_a_ceiling(self, mdb):
        h = new_person("TEST_Tentativi")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "TEST_parte", "start_s": 0}, headers=h)
        requests.post(f"{API}/sessions/{sid}/finish", headers=h)
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
        q = {"_id": ObjectId(sid)}

        def fail_and_retry():
            wait_analysis(h, sid)
            mdb.sessions.update_one(q, {"$set": {"analysis.status": "error"}})
            return requests.post(f"{API}/sessions/{sid}/analyze", headers=h)

        assert [fail_and_retry().status_code for _ in range(AI_TRIES)] == [200] * (AI_TRIES - 1) + [429]
        assert "al sicuro" in requests.post(f"{API}/sessions/{sid}/analyze", headers=h).json()["detail"]
        # il giorno dopo si può riprovare
        mdb.sessions.update_one(q, {"$set": {"ai_tries.analysis.0": "2020-01-01T00:00:00+00:00"}})
        assert fail_and_retry().status_code == 200
        # se è già finita non è un problema di tentativi
        wait_analysis(h, sid)
        assert requests.post(f"{API}/sessions/{sid}/analyze", headers=h).status_code == 409


class TestClientIp:
    """Chi chiama non può scegliersi l'indirizzo con cui viene contato."""

    @staticmethod
    def ip(*headers, host="10.0.0.1"):
        from starlette.requests import Request

        raw = [(k.encode(), v.encode()) for k, v in headers]
        return client_ip(Request({"type": "http", "headers": raw, "client": (host, 1)}))

    def test_forged_forwarded_for_is_ignored(self, monkeypatch):
        monkeypatch.setenv("TRUST_PROXY", "true")
        fake = [("x-forwarded-for", f"1.1.1.{i}, 203.0.113.9") for i in range(3)]
        assert {self.ip(f) for f in fake} == {"203.0.113.9"}
        assert self.ip(("x-forwarded-for", "1.1.1.1"), ("x-forwarded-for", "203.0.113.9")) == "203.0.113.9"
        assert {self.ip(f, ("cf-connecting-ip", "198.51.100.7")) for f in fake} == {"198.51.100.7"}

    def test_bad_values_fall_back(self, monkeypatch):
        monkeypatch.setenv("TRUST_PROXY", "true")
        assert self.ip(("cf-connecting-ip", "ciao"), ("x-forwarded-for", "203.0.113.9")) == "203.0.113.9"
        assert self.ip(("x-forwarded-for", "ciao")) == "10.0.0.1"

    def test_without_proxy_headers_do_not_count(self, monkeypatch):
        monkeypatch.setenv("TRUST_PROXY", "false")
        assert self.ip(("x-forwarded-for", "1.1.1.1"), ("cf-connecting-ip", "1.1.1.1")) == "10.0.0.1"

    def test_ipv6_counted_by_network(self, monkeypatch):
        monkeypatch.setenv("TRUST_PROXY", "true")
        a, b, c = (self.ip(("cf-connecting-ip", v)) for v in ("2001:db8:1:2::1", "2001:db8:1:2:ffff::9", "2001:db8:1:3::1"))
        assert a == b != c


class TestLimiter:
    def test_blocks_after_max_and_frees_after_window(self):
        lim = Limiter()
        assert all(lim.hit("ip", 3, now=t) for t in (0, 1, 2))
        assert not lim.hit("ip", 3, now=3)
        assert lim.hit("altro-ip", 3, now=3)  # gli altri indirizzi non sono toccati
        assert lim.hit("ip", 3, now=WINDOW_S + 0.5)
