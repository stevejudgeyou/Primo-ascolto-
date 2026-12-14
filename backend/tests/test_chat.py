# Step 10: i miei dati e chat persona-psicologo
import os

import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API
from test_requests import pause, story_to, verified_psy
from test_story_api import new_person

IDENTITY = {
    "first_name": " Luna ", "last_name": "Rossi", "tax_code": "rsslnu80a41a944b",
    "street": "Via Indipendenza 1", "postal_code": "40121", "city": "Bologna", "province": "bo",
    "email": "Luna.Rossi@example.com", "phone": "+39 333 1234567",
}
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def accepted_pair():
    ph, pid = verified_psy()
    h, sid, _ = story_to(pid)
    assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 200
    return ph, h, sid


class TestIdentity:
    def test_save_read_encrypted(self):
        h = new_person("TEST_Ident")
        assert requests.get(f"{API}/persons/me/identity", headers=h).json()["identity"] is None
        r = requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
        assert r.status_code == 200, r.text
        d = r.json()["identity"]
        assert d["first_name"] == "Luna" and d["province"] == "BO" and d["email"] == "luna.rossi@example.com"
        assert requests.get(f"{API}/persons/me/identity", headers=h).json()["identity"] == d
        me = requests.get(f"{API}/persons/me", headers=h).json()
        raw = db.persons.find_one({"_id": ObjectId(me["id"])})
        assert "Rossi" not in str(raw) and raw["identity_enc"]  # cifrati nel database

    def test_validation(self):
        h = new_person("TEST_Ident2")
        for bad in ({"tax_code": "ABC"}, {"postal_code": "4O121"}, {"province": "12"}, {"email": "no"}, {"phone": "abc"}):
            assert requests.put(f"{API}/persons/me/identity", json={**IDENTITY, **bad}, headers=h).status_code in (400, 422), bad


class TestChat:
    def test_closed_until_accepted(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            assert requests.get(f"{API}/sessions/{sid}/chat", headers=h).status_code == 409
            assert requests.post(f"{API}/psy/requests/{sid}/chat", json={"text": "Ciao"}, headers=ph).status_code == 409
        finally:
            pause(ph)

    def test_first_message_shares_identity(self):
        ph, h, sid = accepted_pair()
        try:
            # lo psicologo può scrivere per primo, ma non vede ancora i dati
            assert requests.post(f"{API}/psy/requests/{sid}/chat", json={"text": "Buongiorno, ho letto il suo racconto."}, headers=ph).status_code == 200
            assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).json()["identity"] is None
            assert requests.get(f"{API}/sessions/{sid}/chat/unread", headers=h).json()["unread"] == 1
            # senza dati o senza condividerli il primo messaggio non parte
            assert requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Grazie", "share_identity": True}, headers=h).status_code == 409
            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            assert requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Grazie", "share_identity": False}, headers=h).status_code == 409
            r = requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Grazie", "share_identity": True}, headers=h)
            assert r.status_code == 200 and r.json()["risk"] is False
            c = requests.get(f"{API}/sessions/{sid}/chat", headers=h).json()
            assert c["identity_shared"] is True and [m["sender"] for m in c["messages"]] == ["psy", "person"]
            assert requests.get(f"{API}/sessions/{sid}/chat/unread", headers=h).json()["unread"] == 0
            lst = requests.get(f"{API}/psy/requests", headers=ph).json()["requests"]
            assert next(x for x in lst if x["id"] == sid)["unread"] == 1
            d = requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).json()
            assert d["identity"]["tax_code"] == "RSSLNU80A41A944B" and d["messages"][1]["text"] == "Grazie"
            assert next(x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid)["unread"] == 0
            # dopo il primo, i messaggi non chiedono più la condivisione
            assert requests.post(f"{API}/sessions/{sid}/chat", json={"text": "A giovedì"}, headers=h).status_code == 200
            raw = db.messages.find_one({"session_id": sid, "sender": "person"})
            assert "Grazie" not in str(raw)  # cifrati nel database
        finally:
            pause(ph)

    def test_risk_in_message(self):
        ph, h, sid = accepted_pair()
        try:
            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            r = requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Stanotte penso di farla finita.", "share_identity": True}, headers=h)
            assert r.status_code == 200 and r.json()["risk"] is True
            item = next(x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid)
            assert item["unread_risk"] is True
            assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).json()["messages"][0]["risk"] is True
            item = next(x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid)
            assert item["unread_risk"] is False  # letto
        finally:
            pause(ph)

    def test_others_cannot_read(self):
        ph, h, sid = accepted_pair()
        try:
            other_person = new_person("TEST_Other")
            assert requests.get(f"{API}/sessions/{sid}/chat", headers=other_person).status_code == 404
            other_psy, _ = verified_psy()
            pause(other_psy)
            assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=other_psy).status_code == 404
        finally:
            pause(ph)
