# AscoltaMente - Step 1 onboarding API tests (consent, anonymous person, signature)
import concurrent.futures

import pytest
import requests

from consent_text import CONSENT_VERSION
from conftest import BASE_URL

SIG = {"paths": ["M10,10 L20,20 L30,25"], "width": 320.0, "height": 180.0}


@pytest.fixture
def s():
    sess = requests.Session()
    sess.headers.update({"Content-Type": "application/json"})
    return sess


def new_person(s, alias="TEST_Mario"):
    r = s.post(f"{BASE_URL}/api/persons", json={"alias": alias, "age_confirmed": True})
    assert r.status_code == 201, r.text
    return r.json()


def auth(tok):
    return {"Authorization": f"Bearer {tok}"}


# Consent text
class TestConsentText:
    def test_current(self, s):
        r = s.get(f"{BASE_URL}/api/consent/current")
        assert r.status_code == 200
        d = r.json()
        assert d["version"] == CONSENT_VERSION
        assert "112" in d["text"] and d["text"].startswith("Consenso informato")


# Person creation
class TestPersonCreate:
    def test_create_ok(self, s):
        d = new_person(s, "  TEST_Luca  ")
        assert isinstance(d["token"], str) and len(d["token"]) > 20
        p = d["person"]
        assert p["alias"] == "TEST_Luca"
        assert p["consent"] is None
        assert p["age_confirmed_at"] and p["created_at"] and p["id"]
        assert "_id" not in p

    def test_age_false(self, s):
        r = s.post(f"{BASE_URL}/api/persons", json={"alias": "TEST_x", "age_confirmed": False})
        assert r.status_code == 400

    def test_alias_empty(self, s):
        r = s.post(f"{BASE_URL}/api/persons", json={"alias": "", "age_confirmed": True})
        assert r.status_code in (400, 422)

    def test_alias_spaces(self, s):
        r = s.post(f"{BASE_URL}/api/persons", json={"alias": "    ", "age_confirmed": True})
        assert r.status_code == 400

    def test_alias_too_long(self, s):
        r = s.post(f"{BASE_URL}/api/persons", json={"alias": "T" * 41, "age_confirmed": True})
        assert r.status_code == 422

    def test_alias_40_ok(self, s):
        r = s.post(f"{BASE_URL}/api/persons", json={"alias": "TEST_" + "a" * 35, "age_confirmed": True})
        assert r.status_code == 201


# Session / me
class TestMe:
    def test_no_token(self, s):
        assert s.get(f"{BASE_URL}/api/persons/me").status_code == 401

    def test_bad_token(self, s):
        assert s.get(f"{BASE_URL}/api/persons/me", headers=auth("abc.def.ghi")).status_code == 401

    def test_valid(self, s):
        d = new_person(s)
        r = s.get(f"{BASE_URL}/api/persons/me", headers=auth(d["token"]))
        assert r.status_code == 200
        assert r.json()["id"] == d["person"]["id"]
        assert r.json()["alias"] == "TEST_Mario"


# Consent signing
class TestSign:
    def test_sign_flow(self, s):
        d = new_person(s)
        h = auth(d["token"])
        r = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": SIG}, headers=h)
        assert r.status_code == 200, r.text
        c = r.json()["consent"]
        assert c["version"] == CONSENT_VERSION and len(c["text_sha256"]) == 64
        assert c["signature"]["paths"] == SIG["paths"] and c["signed_at"]
        # persisted
        me = s.get(f"{BASE_URL}/api/persons/me", headers=h).json()
        assert me["consent"]["signed_at"] == c["signed_at"]
        assert me["consent"]["text_sha256"] == c["text_sha256"]
        # second signature
        r2 = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": SIG}, headers=h)
        assert r2.status_code == 409

    def test_wrong_version(self, s):
        d = new_person(s)
        r = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": "0.9", "signature": SIG}, headers=auth(d["token"]))
        assert r.status_code == 409

    def test_empty_paths(self, s):
        d = new_person(s)
        h = auth(d["token"])
        for paths in ([], ["   "]):
            r = s.post(f"{BASE_URL}/api/persons/me/consent",
                       json={"version": CONSENT_VERSION, "signature": {"paths": paths, "width": 1, "height": 1}}, headers=h)
            assert r.status_code == 400

    def test_typed_signature(self, s):
        """Chi non può disegnare firma scrivendo il nome che ha scelto (senza badare a maiuscole e spazi)."""
        d = new_person(s)
        h = auth(d["token"])
        for wrong in ("", "   ", "Un altro nome"):
            r = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": {"typed_name": wrong}}, headers=h)
            assert r.status_code == 400, wrong
        r = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": {"typed_name": " test_MARIO "}}, headers=h)
        assert r.status_code == 200, r.text
        sig = r.json()["consent"]["signature"]
        assert sig["typed_name"] == "TEST_Mario" and sig["paths"] == []

    def test_no_token(self, s):
        r = s.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": SIG})
        assert r.status_code == 401

    def test_concurrent_double_sign(self, s):
        """Race: two parallel signatures should not both return 200 with different data"""
        d = new_person(s)
        h = {**auth(d["token"]), "Content-Type": "application/json"}

        def go(i):
            sig = {**SIG, "paths": [f"M{i},{i} L50,50"]}
            return requests.post(f"{BASE_URL}/api/persons/me/consent", json={"version": CONSENT_VERSION, "signature": sig}, headers=h)

        with concurrent.futures.ThreadPoolExecutor(8) as ex:
            res = list(ex.map(go, range(8)))
        oks = [r for r in res if r.status_code == 200]
        stored = s.get(f"{BASE_URL}/api/persons/me", headers=auth(d["token"])).json()["consent"]
        print("200s:", len(oks), "codes:", [r.status_code for r in res])
        for r in oks:
            assert r.json()["consent"]["signature"]["paths"] == stored["signature"]["paths"], \
                "API returned 200 with a signature that was NOT stored"
