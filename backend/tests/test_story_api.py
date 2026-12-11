# Primo Ascolto - Step 2 story API tests (sessions, text parts, finish, encrypted audio in GridFS)
import os

import pytest
import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API

SIG = {"paths": ["M10,10 L20,20 L30,25"], "width": 320.0, "height": 180.0}
AUDIO_BYTES = b"RIFF" + b"TEST_AUDIO_PAYLOAD_" * 500


@pytest.fixture(scope="module")
def mdb():
    c = MongoClient(os.environ["MONGO_URL"])
    yield c[os.environ["DB_NAME"]]
    c.close()


def new_person(alias="TEST_Story", consent=True):
    r = requests.post(f"{API}/persons", json={"alias": alias, "age_confirmed": True})
    assert r.status_code == 201, r.text
    tok = r.json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    if consent:
        v = requests.get(f"{API}/consent/current").json()["version"]
        r = requests.post(f"{API}/persons/me/consent", json={"version": v, "signature": SIG}, headers=h)
        assert r.status_code == 200, r.text
    return h


# Session creation
class TestSessions:
    def test_no_consent_403(self):
        h = new_person("TEST_NoConsent", consent=False)
        r = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h)
        assert r.status_code == 403
        assert requests.get(f"{API}/sessions/current", headers=h).status_code == 403

    def test_no_token_401(self):
        assert requests.post(f"{API}/sessions", json={"mode": "text"}).status_code == 401

    def test_invalid_mode_422(self):
        h = new_person()
        assert requests.post(f"{API}/sessions", json={"mode": "video"}, headers=h).status_code == 422

    def test_create_idempotent_and_switch(self):
        h = new_person()
        assert requests.get(f"{API}/sessions/current", headers=h).json() is None
        a = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()
        assert a["mode"] == "audio" and a["status"] == "draft" and a["text_parts"] == [] and a["audio"] is None
        b = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()
        assert b["id"] == a["id"]
        c = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()
        assert c["id"] == a["id"] and c["mode"] == "text"
        cur = requests.get(f"{API}/sessions/current", headers=h).json()
        assert cur["id"] == a["id"] and cur["mode"] == "text"
        me = requests.get(f"{API}/persons/me", headers=h).json()
        assert me["current_session"] == {"id": a["id"], "status": "draft", "mode": "text"}
        # write a part -> switching back blocked
        r = requests.post(f"{API}/sessions/{a['id']}/text-parts", json={"text": "ciao", "start_s": 3}, headers=h)
        assert r.status_code == 200
        r = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h)
        assert r.status_code == 409
        r = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h)
        assert r.status_code == 200 and len(r.json()["text_parts"]) == 1


# Text parts + finish
class TestTextFlow:
    def test_text_parts_full_flow(self):
        h = new_person()
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        # finish without parts -> 400
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h).status_code == 400
        # validation
        for body in [{"text": "x", "start_s": -1}, {"text": "x", "start_s": 901}, {"text": "", "start_s": 0},
                     {"text": "a" * 2001, "start_s": 0}]:
            assert requests.post(f"{API}/sessions/{sid}/text-parts", json=body, headers=h).status_code == 422, body
        assert requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "   ", "start_s": 0}, headers=h).status_code == 400
        p0 = requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "  TEST_uno  ", "start_s": 65}, headers=h).json()
        assert p0["idx"] == 0 and p0["start_s"] == 65 and p0["text"] == "TEST_uno"
        p1 = requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "TEST_due", "start_s": 10}, headers=h).json()
        assert p1["idx"] == 1 and p1["start_s"] == 65  # never lower than previous
        p2 = requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "a" * 2000, "start_s": 900}, headers=h).json()
        assert p2["idx"] == 2 and p2["start_s"] == 900
        cur = requests.get(f"{API}/sessions/current", headers=h).json()
        assert [p["idx"] for p in cur["text_parts"]] == [0, 1, 2]
        # audio upload on text session -> 409
        r = requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("a.webm", AUDIO_BYTES, "audio/webm")},
                          data={"duration_s": "10"}, headers=h)
        assert r.status_code == 409
        f = requests.post(f"{API}/sessions/{sid}/finish", headers=h)
        assert f.status_code == 200 and f.json()["status"] == "recorded" and f.json()["finished_at"]
        assert requests.get(f"{API}/persons/me", headers=h).json()["current_session"]["status"] == "recorded"
        # after finish
        assert requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "x", "start_s": 900}, headers=h).status_code == 409
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h).status_code == 409
        assert requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).status_code == 409
        assert requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).status_code == 409

    def test_text_part_on_audio_session_409(self):
        h = new_person()
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
        assert requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "x", "start_s": 0}, headers=h).status_code == 409
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h).status_code == 409

    def test_other_person_404(self):
        h1, h2 = new_person("TEST_A"), new_person("TEST_B")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h1).json()["id"]
        assert requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "x", "start_s": 0}, headers=h2).status_code == 404
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h2).status_code == 404
        assert requests.post(f"{API}/sessions/not-an-id/finish", headers=h1).status_code == 404
        assert requests.post(f"{API}/sessions/{ObjectId()}/text-parts", json={"text": "x", "start_s": 0}, headers=h1).status_code == 404


# Audio upload, encrypted in GridFS
class TestAudio:
    def test_audio_validation_and_encryption(self, mdb):
        h = new_person()
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
        up = lambda data, dur: requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", data, "audio/webm")},
                                              data={"duration_s": dur}, headers=h)
        assert up(AUDIO_BYTES, "0").status_code == 400
        assert up(AUDIO_BYTES, "-3").status_code == 400
        assert up(AUDIO_BYTES, "906").status_code == 400
        assert up(b"", "10").status_code == 400
        assert mdb["audio.files"].count_documents({"metadata.session_id": sid}) == 0
        r = up(AUDIO_BYTES, "905")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["status"] == "recorded" and d["audio"]["size"] == len(AUDIO_BYTES) and d["audio"]["duration_s"] == 900
        assert "file_id" not in d["audio"]
        # GridFS content must be encrypted
        files = list(mdb["audio.files"].find({"metadata.session_id": sid}))
        assert len(files) == 1
        chunks = b"".join(c["data"] for c in mdb["audio.chunks"].find({"files_id": files[0]["_id"]}).sort("n", 1))
        assert chunks and chunks != AUDIO_BYTES and b"TEST_AUDIO_PAYLOAD_" not in chunks
        assert chunks.startswith(b"gAAAAA")  # Fernet token
        sess = mdb.sessions.find_one({"_id": ObjectId(sid)})
        assert sess["audio"]["file_id"] == str(files[0]["_id"]) and sess["audio"]["encrypted"] is True
        # second upload -> 409, no orphan file
        assert up(AUDIO_BYTES, "10").status_code == 409
        assert mdb["audio.files"].count_documents({"metadata.session_id": sid}) == 1
        me = requests.get(f"{API}/persons/me", headers=h).json()
        assert me["current_session"] == {"id": sid, "status": "recorded", "mode": "audio"}

    def test_audio_other_person_404(self):
        h1, h2 = new_person("TEST_A"), new_person("TEST_B")
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h1).json()["id"]
        r = requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                          data={"duration_s": "5"}, headers=h2)
        assert r.status_code == 404
