# La persona non resta bloccata se lo psicologo che ha accettato non risponde o non è più verificato
from datetime import datetime, timedelta, timezone

import requests
from bson import ObjectId

import admin_psy
from conftest import API
from test_chat import IDENTITY, accepted_pair, db
from test_requests import pause, story_to, verified_psy


def change(h, sid):
    return requests.get(f"{API}/sessions/{sid}/match/change", headers=h).json()["change"]


def do_change(h, sid):
    return requests.post(f"{API}/sessions/{sid}/match/change", headers=h)


def ago(hours):
    return (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()


def write(h, sid, text="Buongiorno, quando possiamo sentirci?"):
    requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
    r = requests.post(f"{API}/sessions/{sid}/chat", json={"text": text, "share_identity": True}, headers=h)
    assert r.status_code == 200, r.text


def move_messages(sid, sender, hours):
    db.messages.update_many({"session_id": sid, "sender": sender}, {"$set": {"created_at": ago(hours)}})


def psy_email(pid):
    return db.psychologists.find_one({"_id": ObjectId(pid)})["email"]


class TestNoReply:
    def test_wait_48_hours_then_change(self):
        ph, h, sid = accepted_pair()
        try:
            write(h, sid)
            c = change(h, sid)
            assert c["allowed"] is False and c["reason"] == "no_reply" and c["from"]
            assert do_change(h, sid).status_code == 409
            move_messages(sid, "person", 49)
            assert change(h, sid)["allowed"] is True
            # un secondo messaggio non fa ripartire l'attesa
            write(h, sid, "Mi legge?")
            assert change(h, sid)["allowed"] is True

            pid = db.sessions.find_one({"_id": ObjectId(sid)})["match"]["chosen_id"]
            r = do_change(h, sid)
            assert r.status_code == 200, r.text
            m = r.json()["match"]
            assert m["status"] == "ended" and m["ended_by"] == "person" and pid in m["tried_ids"]
            assert r.json()["delete_at"]  # se non sceglie nessuno, il racconto si cancella come sempre
            # lo psicologo di prima non vede più niente, la chat non c'è più
            assert requests.get(f"{API}/psy/requests/{sid}", headers=ph).status_code == 404
            assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).status_code in (404, 409)
            assert db.messages.count_documents({"session_id": sid}) == 0
            assert do_change(h, sid).status_code == 409
        finally:
            pause(ph)

    def test_reply_stops_the_wait(self):
        ph, h, sid = accepted_pair()
        try:
            write(h, sid)
            move_messages(sid, "person", 60)
            requests.post(f"{API}/psy/requests/{sid}/chat", json={"text": "Eccomi, mi scusi."}, headers=ph)
            assert change(h, sid) is None and do_change(h, sid).status_code == 409
            # se poi smette di rispondere, l'attesa riparte dal primo messaggio senza risposta
            move_messages(sid, "psy", 55)
            write(h, sid, "Va bene lunedì?")
            assert change(h, sid)["allowed"] is False
        finally:
            pause(ph)

    def test_nobody_wrote(self):
        ph, h, sid = accepted_pair()
        try:
            assert change(h, sid)["allowed"] is False
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.responded_at": ago(49)}})
            assert change(h, sid)["allowed"] is True
        finally:
            pause(ph)

    def test_pending_waits_for_its_own_deadline(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            assert change(h, sid) is None and do_change(h, sid).status_code == 409
        finally:
            pause(ph)


class TestNotVerifiedAnymore:
    def test_change_at_once_and_new_psychologist_starts_from_zero(self):
        ph, h, sid = accepted_pair()
        other, other_id = verified_psy()
        try:
            write(h, sid, "Un messaggio privato")
            pid = db.sessions.find_one({"_id": ObjectId(sid)})["match"]["chosen_id"]
            admin_psy.main(["x", "revoca", psy_email(pid)])
            assert change(h, sid) == {"allowed": True, "reason": "unavailable", "from": None}
            assert do_change(h, sid).status_code == 200

            requests.put(
                f"{API}/sessions/{sid}/choices",
                json={"themes": ["identità e orientamento"], "mode": "online", "max_budget_eur": None},
                headers=h,
            )
            m = requests.post(f"{API}/sessions/{sid}/match", headers=h).json()["match"]
            ids = [p["psychologist"]["id"] for p in m["proposals"]]
            assert pid not in ids and other_id in ids
            assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": other_id}, headers=h).status_code == 200
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=other).status_code == 200
            chat = requests.get(f"{API}/psy/requests/{sid}/chat", headers=other).json()
            assert chat["identity"] is None and chat["messages"] == []
        finally:
            pause(ph)
            pause(other)

    def test_same_proposal_does_not_carry_shared_data(self):
        """Scegliendo un'altra delle opzioni già proposte, i dati condivisi con il primo non passano al secondo."""
        other, other_id = verified_psy()
        ph, pid = verified_psy()
        try:
            h, sid, others = story_to(pid)
            assert other_id in others
            requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
            write(h, sid)
            admin_psy.main(["x", "revoca", psy_email(pid)])
            assert do_change(h, sid).status_code == 200
            assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": pid}, headers=h).status_code == 409
            r = requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": other_id}, headers=h)
            assert r.status_code == 200 and r.json()["match"]["ended_at"] is None
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=other).status_code == 200
            assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=other).json()["identity"] is None
        finally:
            pause(ph)
            pause(other)

    def test_only_the_owner(self):
        ph, h, sid = accepted_pair()
        ph2, h2, _ = accepted_pair()
        try:
            assert requests.get(f"{API}/sessions/{sid}/match/change", headers=h2).status_code == 404
            assert do_change(h2, sid).status_code == 404
        finally:
            pause(ph)
            pause(ph2)
