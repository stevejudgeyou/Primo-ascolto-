# Step 13: supervisione tra professionisti
import os
from datetime import datetime, timedelta, timezone

import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API
from supervision import patient_data_found
from test_psy import PASSWORD, auth, register
from test_requests import pause, verified_psy

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
OFFER = {
    "active": True, "approach": "Cognitivo-comportamentale", "themes": ["ansia e preoccupazioni"],
    "modes": ["online"], "fee_eur": 70, "bio": "Supervisiono da dieci anni.",
}
REASON = "Vorrei confrontarmi su un caso di attacchi di panico in una giovane adulta che non migliora."


def supervisor():
    h, pid = verified_psy()
    pause(h)  # niente nuove persone dallo smistamento
    assert requests.put(f"{API}/psy/me/supervision", json=OFFER, headers=h).status_code == 200
    return h, pid


def ask(h, sup_id, **over):
    body = {"supervisor_id": sup_id, "reason": REASON, "mode": "online", "no_patient_data": True, **over}
    return requests.post(f"{API}/psy/supervision/requests", json=body, headers=h)


def off(h):
    requests.put(f"{API}/psy/me/supervision", json={"active": False}, headers=h)


class TestOffer:
    def test_only_verified(self):
        r, _ = register()
        h = auth(r.json()["token"])
        assert requests.get(f"{API}/psy/supervisors", headers=h).status_code == 403
        assert requests.put(f"{API}/psy/me/supervision", json=OFFER, headers=h).status_code == 403

    def test_offer_and_list(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            d = requests.get(f"{API}/psy/supervisors", headers=h).json()
            item = next(x for x in d["supervisors"] if x["id"] == sid)
            assert item["approach"] == "Cognitivo-comportamentale" and item["fee_eur"] == 70 and d["platform_fee_eur"] == 20
            assert "email" not in item
            # chi offre non vede sé stesso
            assert all(x["id"] != sid for x in requests.get(f"{API}/psy/supervisors", headers=sh).json()["supervisors"])
            off(sh)
            assert all(x["id"] != sid for x in requests.get(f"{API}/psy/supervisors", headers=h).json()["supervisors"])
        finally:
            off(sh)

    def test_offer_validation(self):
        sh, _ = supervisor()
        try:
            for bad in ({"approach": ""}, {"themes": []}, {"modes": []}, {"modes": ["di persona"], "city": None}, {"themes": ["boh"]}):
                assert requests.put(f"{API}/psy/me/supervision", json={**OFFER, **bad}, headers=sh).status_code == 400, bad
        finally:
            off(sh)


class TestRequests:
    def test_flow_and_chat(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            assert ask(h, sid, no_patient_data=False).status_code == 400
            assert ask(h, sid, mode="di persona").status_code == 400
            r = ask(h, sid)
            assert r.status_code == 201, r.text
            rid = r.json()["id"]
            assert r.json()["status"] == "pending" and r.json()["platform_fee_eur"] == 20 and r.json()["fee_eur"] == 70
            assert ask(h, sid).status_code == 409  # una richiesta aperta per volta
            raw = db.supervision_requests.find_one({"_id": ObjectId(rid)})
            assert "panico" not in str(raw)  # cifrata nel database
            # chi riceve vede il motivo e risponde; chi chiede non può accettare da sé
            got = requests.get(f"{API}/psy/supervision/requests", headers=sh).json()
            assert got["received"][0]["id"] == rid and "reason" not in got["received"][0]
            assert requests.get(f"{API}/psy/supervision/requests/{rid}", headers=sh).json()["reason"] == REASON
            assert requests.post(f"{API}/psy/supervision/requests/{rid}/accept", headers=h).status_code == 403
            assert requests.get(f"{API}/psy/supervision/requests/{rid}/chat", headers=h).status_code == 409
            assert requests.post(f"{API}/psy/supervision/requests/{rid}/accept", headers=sh).json()["status"] == "accepted"
            assert requests.post(f"{API}/psy/supervision/requests/{rid}/decline", headers=sh).status_code == 409
            # chat
            assert requests.post(f"{API}/psy/supervision/requests/{rid}/chat", json={"text": "Grazie! Martedì alle 14?"}, headers=h).status_code == 200
            assert requests.get(f"{API}/psy/supervision/requests", headers=sh).json()["received"][0]["unread"] == 1
            c = requests.get(f"{API}/psy/supervision/requests/{rid}/chat", headers=sh).json()["messages"]
            assert c[0]["text"] == "Grazie! Martedì alle 14?" and c[0]["mine"] is False
            assert requests.get(f"{API}/psy/supervision/requests", headers=sh).json()["received"][0]["unread"] == 0
            bad = requests.post(f"{API}/psy/supervision/requests/{rid}/chat", json={"text": "Il paziente è RSSMRA80A01H501U"}, headers=sh)
            assert bad.status_code == 400 and "codice fiscale" in bad.json()["detail"]
            # altri psicologi non vedono nulla
            other, _ = verified_psy()
            pause(other)
            assert requests.get(f"{API}/psy/supervision/requests/{rid}", headers=other).status_code == 404
        finally:
            off(sh)

    def test_patient_data_blocked(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            for text in ("Scrivetemi a mario.rossi@example.com", "Il numero è 333 123 4567", "CF RSSMRA80A01H501U"):
                assert ask(h, sid, reason=text).status_code == 400, text
        finally:
            off(sh)

    def test_expires_after_48h(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        try:
            rid = ask(h, sid).json()["id"]
            past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
            db.supervision_requests.update_one({"_id": ObjectId(rid)}, {"$set": {"expires_at": past}})
            assert requests.get(f"{API}/psy/supervision/requests/{rid}", headers=h).json()["status"] == "expired"
            assert requests.post(f"{API}/psy/supervision/requests/{rid}/accept", headers=sh).status_code == 409
            assert ask(h, sid).status_code == 201  # può chiedere di nuovo
        finally:
            off(sh)

    def test_deleted_with_account(self):
        sh, sid = supervisor()
        h, _ = verified_psy()
        pause(h)
        rid = ask(h, sid).json()["id"]
        requests.post(f"{API}/psy/supervision/requests/{rid}/accept", headers=sh)
        requests.post(f"{API}/psy/supervision/requests/{rid}/chat", json={"text": "Ciao"}, headers=h)
        assert requests.post(f"{API}/psy/me/delete", json={"password": PASSWORD}, headers=sh).status_code == 200
        assert db.supervision_requests.find_one({"_id": ObjectId(rid)}) is None
        assert db.supervision_messages.count_documents({"request_id": rid}) == 0


def test_patient_data_patterns():
    assert patient_data_found("Ha 34 anni e lavora in banca dal 2019.") is None
    assert patient_data_found("tel. +39 347 1234567") == "un numero di telefono"
