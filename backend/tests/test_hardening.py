# Problemi minori della revisione del 28/12: blocco password, impostazioni, cifratura, avvisi di supervisione, PDF
import asyncio
import logging
import os
from concurrent.futures import ThreadPoolExecutor

import pytest
import requests
from bson import ObjectId
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pymongo import AsyncMongoClient, MongoClient

import datacrypt
import jwt
import psy
from clinical_consent import build_pdf
from conftest import API, BASE_URL
from consent_text import CONSENT_TEXT
from settings import SECURITY_HEADERS, api_docs, check_settings
from story import Session, safety_due
from test_psy import PASSWORD, register
from test_push import assert_generic, new_token, pushes
from test_requests import CHOICES, pause, story_to, verified_psy
from test_story_api import new_person
from test_supervision import ask, future, new_group, off, supervisor

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def login(email, password):
    return requests.post(f"{API}/psy/login", json={"email": email, "password": password}).status_code


class TestLogin:
    def test_many_tries_at_once_do_not_pass_the_limit(self):
        _, email = register()
        with ThreadPoolExecutor(20) as pool:
            codes = list(pool.map(lambda _: login(email, "sbagliata!!"), range(20)))
        assert codes.count(401) <= psy.MAX_FAILED_LOGINS and codes.count(401) + codes.count(429) == 20
        assert login(email, PASSWORD) == 429
        # passato il tempo si entra di nuovo, e il conto riparte
        db.psychologists.update_one({"email": email}, {"$set": {"locked_until": "2020-01-01T00:00:00+00:00"}})
        assert login(email, "sbagliata!!") == 401 and login(email, PASSWORD) == 200
        d = db.psychologists.find_one({"email": email})
        assert d["failed_logins"] == 0 and d["locked_until"] is None

    def test_count_left_over_does_not_lock_forever(self):
        """Il server si è fermato tra il conto e il blocco: l'account si blocca per 15 minuti, non per sempre."""
        _, email = register()
        db.psychologists.update_one({"email": email}, {"$set": {"failed_logins": 7}})
        assert login(email, PASSWORD) == 429
        d = db.psychologists.find_one({"email": email})
        assert d["failed_logins"] == 0 and d["locked_until"]

    def test_database_error_is_not_a_logout(self):
        class Broken:
            async def find_one(self, *_):
                raise ConnectionError("database giù")

        class FakeDb:
            psychologists = Broken()

        current = psy.psy_auth(FakeDb(), "x" * 40, "HS256")
        good = jwt.encode({"sub": str(ObjectId()), "role": "psy"}, "x" * 40, algorithm="HS256")
        with pytest.raises(ConnectionError):
            asyncio.run(current(HTTPAuthorizationCredentials(scheme="Bearer", credentials=good)))
        with pytest.raises(HTTPException) as e:
            asyncio.run(current(HTTPAuthorizationCredentials(scheme="Bearer", credentials="rotto")))
        assert e.value.status_code == 401


class TestSettings:
    def test_weak_or_equal_keys_refused(self, monkeypatch):
        check_settings()
        for bad in ("", "cambiami"):
            monkeypatch.setenv("JWT_SECRET", bad)
            with pytest.raises(RuntimeError):
                check_settings()
        monkeypatch.setenv("JWT_SECRET", "x" * 40)
        monkeypatch.setenv("AUDIO_ENC_KEY", os.environ["DATA_ENC_KEY"])
        with pytest.raises(RuntimeError):
            check_settings()

    def test_warning_with_real_services(self, monkeypatch, caplog):
        monkeypatch.setenv("ALLOWED_ORIGINS", "")
        monkeypatch.setenv("RATE_LIMIT_PER_IP", "0")
        with caplog.at_level(logging.WARNING):
            check_settings()
            assert not caplog.records
            monkeypatch.setenv("ANALYSIS_PROVIDER", "mistral")
            check_settings()
        assert len(caplog.records) == 2

    def test_headers_and_no_public_docs(self, monkeypatch):
        r = requests.get(f"{API}/consent/current")
        assert all(r.headers[k] == v for k, v in SECURITY_HEADERS.items()) and r.headers["Cache-Control"] == "no-store"
        assert "openapi" not in requests.get(f"{BASE_URL}/openapi.json").text
        monkeypatch.setenv("API_DOCS", "true")
        assert api_docs() == {}


class TestSealedFields:
    def test_alias_city_budget_and_reason(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            requests.post(f"{API}/psy/requests/{sid}/decline", json={"reason": "TEST_motivo"}, headers=ph)
            raw = db.sessions.find_one({"_id": ObjectId(sid)})
            assert datacrypt.unseal(raw["match"]["decline_reason"]) == "TEST_motivo" != raw["match"]["decline_reason"]
            assert "TEST_motivo" not in requests.get(f"{API}/sessions/current", headers=h).text
            body = {**CHOICES, "mode": "di persona", "city": "Bologna", "max_budget_eur": 0}
            c = requests.put(f"{API}/sessions/{sid}/choices", json=body, headers=h).json()["choices"]
            assert c["city"] == "Bologna" and c["max_budget_eur"] == 0
            raw = db.sessions.find_one({"_id": ObjectId(sid)})
            assert datacrypt.is_sealed(raw["choices"]["city"]) and datacrypt.is_sealed(raw["choices"]["max_budget_eur"])
            now = requests.get(f"{API}/sessions/current", headers=h).json()["choices"]
            assert now["city"] == "Bologna" and now["max_budget_eur"] == 0
            person = db.persons.find_one({"_id": ObjectId(raw["person_id"])})
            assert datacrypt.unseal(person["alias"]) == "TEST_Req" != person["alias"]
        finally:
            pause(ph)

    def test_old_plain_names_still_work_and_get_sealed(self):
        h = new_person("TEST_Vecchio")
        pid = ObjectId(requests.get(f"{API}/persons/me", headers=h).json()["id"])
        db.persons.update_one({"_id": pid}, {"$set": {"alias": "TEST_Vecchio", "consent.signature.typed_name": "TEST_Vecchio"}})
        assert requests.get(f"{API}/persons/me", headers=h).json()["alias"] == "TEST_Vecchio"

        async def run():
            c = AsyncMongoClient(os.environ["MONGO_URL"])
            try:
                return await datacrypt.seal_legacy_persons(c[os.environ["DB_NAME"]])
            finally:
                await c.close()

        assert asyncio.run(run()) >= 1
        d = db.persons.find_one({"_id": pid})
        assert datacrypt.is_sealed(d["alias"]) and datacrypt.is_sealed(d["consent"]["signature"]["typed_name"])
        me = requests.get(f"{API}/persons/me", headers=h).json()
        assert me["alias"] == me["consent"]["signature"]["typed_name"] == "TEST_Vecchio"
        assert asyncio.run(run()) == 0  # la seconda volta non c'è più niente da cifrare

    def test_unreadable_reason_does_not_stop_deletion(self):
        broken = datacrypt.PREFIX + "gAAAAA" + "x" * 100
        doc = {"person_id": "p", "mode": "text", "created_at": "2026-12-01T10:00:00+00:00",
               "match": {"proposals": [], "created_at": "2026-12-01T10:00:00+00:00", "decline_reason": broken}}
        assert Session.from_mongo(datacrypt.bare_session_doc(doc)).match.proposals == []


def test_old_story_without_answer_is_asked_again_after_a_refusal():
    """Un racconto rifiutato prima di questa regola: la domanda torna, altrimenti la persona non potrebbe più scegliere."""
    def s(status):
        return Session.from_mongo({"person_id": "p", "mode": "text", "status": "recorded", "created_at": "2026-12-01T10:00:00+00:00",
                                   "match": {"proposals": [], "created_at": "2026-12-01T10:00:00+00:00", "chosen_id": "x", "status": status}})
    assert safety_due(s("declined")) and not safety_due(s("accepted"))


class TestSupervisionNotices:
    def with_phone(self, h):
        t = new_token()
        assert requests.put(f"{API}/psy/me/push-token", json={"token": t}, headers=h).status_code == 200
        return t

    def test_request_answer_and_message(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            ts, t = self.with_phone(sh), self.with_phone(h)
            rid = ask(h, sid).json()["id"]
            assert pushes(ts)[0]["notice"] == "psy_supervision_request"
            requests.post(f"{API}/psy/supervision/requests/{rid}/accept", headers=sh)
            assert pushes(t)[0]["notice"] == "psy_supervision_update"
            requests.post(f"{API}/psy/supervision/requests/{rid}/chat", json={"text": "Grazie di cuore"}, headers=h)
            requests.post(f"{API}/psy/supervision/requests/{rid}/chat", json={"text": "Buongiorno"}, headers=sh)
            got_s, got = pushes(ts, 2), pushes(t, 2)
            assert [d["notice"] for d in got_s] == ["psy_supervision_request", "psy_supervision_message"]
            assert [d["notice"] for d in got] == ["psy_supervision_update", "psy_supervision_message"]
            assert_generic(got_s + got)
        finally:
            off(sh)

    def test_group(self):
        sh, _ = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            ts, t = self.with_phone(sh), self.with_phone(h)
            gid = new_group(sh, starts_at=future()).json()["id"]
            requests.post(f"{API}/psy/supervision/groups/{gid}/join", json={"no_patient_data": True}, headers=h)
            requests.post(f"{API}/psy/supervision/groups/{gid}/chat", json={"text": "Ciao"}, headers=h)
            assert [d["notice"] for d in pushes(ts)] == ["psy_supervision_message"]
            requests.post(f"{API}/psy/supervision/groups/{gid}/cancel", headers=sh)
            assert [d["notice"] for d in pushes(t)] == ["psy_supervision_update"]
        finally:
            off(sh)


def test_pdf_writes_foreign_names(caplog):
    cc = {"signed_at": "2026-12-28T10:00:00+00:00", "version": "1.1", "text_sha256": "a" * 64}
    name = "Ștefan Đukić Łukasz Ağca Ольга Ελένη Nguyễn"
    with caplog.at_level(logging.WARNING):
        pdf = build_pdf(f"Consenso\n\nLa persona assistita\n{name}, 50 €, “città” – è", cc, name)
    assert pdf.startswith(b"%PDF")
    assert not [r for r in caplog.records if "missing" in r.getMessage().lower() or "glyph" in r.getMessage().lower()]


def test_app_name_in_consent():
    assert "AscoltaMente" in CONSENT_TEXT and "Primo Ascolto" not in CONSENT_TEXT
