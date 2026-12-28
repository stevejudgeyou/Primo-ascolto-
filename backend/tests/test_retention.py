# Step 12: conservazione e cancellazione dei dati
import asyncio
import os
from datetime import datetime, timedelta, timezone

import jwt
import requests
from bson import ObjectId
from cryptography.fernet import Fernet
from pymongo import AsyncMongoClient, MongoClient

from conftest import API
from retention import seconds_until_night, sweep
from test_chat import IDENTITY, accepted_pair
from test_psy import PASSWORD, register
from test_requests import pause, story_to, verified_psy
from test_review_risk import text_story
from test_story_api import AUDIO_BYTES, new_person
from test_transcription import wait_transcript

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def run_sweep():
    async def go():
        client = AsyncMongoClient(os.environ["MONGO_URL"], tz_aware=True)
        try:
            return await sweep(client[os.environ["DB_NAME"]])
        finally:
            await client.close()

    return asyncio.run(go())


def ago(days: float) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def person_id(h) -> str:
    return requests.get(f"{API}/persons/me", headers=h).json()["id"]


def audio_story(h):
    sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
    requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                  data={"duration_s": "20"}, headers=h)
    wait_transcript(h)
    requests.post(f"{API}/sessions/{sid}/review", headers=h)
    return sid


class TestAudio:
    def test_deleted_when_text_confirmed(self):
        h = new_person("TEST_RetAudio")
        sid = audio_story(h)
        assert db["audio.files"].count_documents({"metadata.session_id": sid}) == 1
        r = requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["audio"]["deleted_at"] and r.json()["audio"]["duration_s"] == 20
        assert db["audio.files"].count_documents({"metadata.session_id": sid}) == 0
        assert db.sessions.find_one({"_id": ObjectId(sid)})["audio"]["file_id"] is None
        # il testo confermato resta
        assert requests.get(f"{API}/sessions/current", headers=h).json()["review"]["confirmed_at"]

    def test_nightly_safety_net(self):
        h = new_person("TEST_RetAudio2")
        sid = audio_story(h)
        # come se la cancellazione alla conferma non fosse riuscita
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"review.confirmed_at": ago(0)}})
        assert run_sweep()["audio"] >= 1
        assert db["audio.files"].count_documents({"metadata.session_id": sid}) == 0
        assert db.sessions.find_one({"_id": ObjectId(sid)})["audio"]["deleted_at"]


class TestStoryRetention:
    def test_delete_at_shown(self):
        h = new_person("TEST_RetDate")
        sid, _ = text_story(h, ["Ciao."])
        d = requests.get(f"{API}/sessions/current", headers=h).json()
        created = datetime.fromisoformat(db.sessions.find_one({"_id": ObjectId(sid)})["created_at"])
        assert datetime.fromisoformat(d["delete_at"]) == created + timedelta(days=30)

    def test_old_unaccepted_story_deleted_account_stays(self):
        h = new_person("TEST_RetOld")
        sid, _ = text_story(h, ["Racconto vecchio."])
        pid = person_id(h)
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"created_at": ago(31)}})
        assert run_sweep()["stories"] >= 1
        assert db.sessions.find_one({"_id": ObjectId(sid)}) is None
        # l'account resta, anche se è vecchio e anche ai controlli delle notti dopo
        db.persons.update_one({"_id": ObjectId(pid)}, {"$set": {"created_at": ago(31)}})
        run_sweep()
        me = requests.get(f"{API}/persons/me", headers=h).json()
        assert me["id"] == pid and me["consent"] and me["step"] is None and me["story_deleted_at"]
        # si può raccontare di nuovo, senza rifare il consenso
        r = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h)
        assert r.status_code in (200, 201) and r.json()["id"] != sid
        me = requests.get(f"{API}/persons/me", headers=h).json()
        assert me["step"] == "write" and me["story_deleted_at"] is None

    def test_recent_story_kept(self):
        h = new_person("TEST_RetNew")
        sid, _ = text_story(h, ["Racconto nuovo."])
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"created_at": ago(29)}})
        run_sweep()
        assert db.sessions.find_one({"_id": ObjectId(sid)})

    def test_pending_and_accepted_kept(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            assert requests.get(f"{API}/sessions/current", headers=h).json()["delete_at"] is None
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"created_at": ago(40)}})
            run_sweep()
            assert db.sessions.find_one({"_id": ObjectId(sid)})  # richiesta in attesa
            requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
            run_sweep()
            assert db.sessions.find_one({"_id": ObjectId(sid)})  # accettata
        finally:
            pause(ph)

    def test_grace_after_decline(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            requests.post(f"{API}/psy/requests/{sid}/decline", json={}, headers=ph)
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"created_at": ago(40)}})
            d = requests.get(f"{API}/sessions/current", headers=h).json()
            assert datetime.fromisoformat(d["delete_at"]) > datetime.now(timezone.utc) + timedelta(days=6)
            run_sweep()
            assert db.sessions.find_one({"_id": ObjectId(sid)})  # 7 giorni per scegliere ancora
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.responded_at": ago(8)}})
            run_sweep()
            assert db.sessions.find_one({"_id": ObjectId(sid)}) is None
        finally:
            pause(ph)

    def test_person_without_story_deleted_after_30_days(self):
        h = new_person("TEST_RetEmpty")
        pid = person_id(h)
        db.persons.update_one({"_id": ObjectId(pid)}, {"$set": {"created_at": ago(31)}})
        assert run_sweep()["persons"] >= 1
        assert db.persons.find_one({"_id": ObjectId(pid)}) is None

    def test_unused_account_deleted_after_12_months(self):
        h = new_person("TEST_RetUnused")
        sid, _ = text_story(h, ["Racconto vecchio."])
        pid = ObjectId(person_id(h))
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"created_at": ago(31)}})
        run_sweep()
        seen = lambda days: db.persons.update_one({"_id": pid}, {"$set": {"last_seen_at": ago(days)}})
        seen(364)
        run_sweep()
        assert db.persons.find_one({"_id": pid})
        # aprire l'app fa ripartire i 12 mesi
        requests.get(f"{API}/persons/me", headers=h)
        assert db.persons.find_one({"_id": pid})["last_seen_at"] > ago(1)
        # account di prima di questa regola: si parte da oggi, non si cancella
        db.persons.update_one({"_id": pid}, {"$unset": {"last_seen_at": ""}})
        run_sweep()
        assert db.persons.find_one({"_id": pid})["last_seen_at"] > ago(1)
        seen(366)
        assert run_sweep()["unused"] >= 1
        assert db.persons.find_one({"_id": pid}) is None

    def test_unused_with_accepted_request_kept(self):
        ph, h, sid = accepted_pair()
        try:
            pid = ObjectId(person_id(h))
            db.persons.update_one({"_id": pid}, {"$set": {"last_seen_at": ago(800)}})
            run_sweep()
            assert db.persons.find_one({"_id": pid}) and db.sessions.find_one({"_id": ObjectId(sid)})
        finally:
            pause(ph)

    def test_night_is_3am_rome(self):
        # 14 dicembre, 01:00 UTC = 02:00 a Roma: mancano 60 minuti
        assert seconds_until_night(datetime(2026, 12, 14, 1, 0, tzinfo=timezone.utc)) == 3600
        # 14 dicembre, 03:00 UTC = 04:00 a Roma: la prossima è domani alle 3
        assert seconds_until_night(datetime(2026, 12, 14, 3, 0, tzinfo=timezone.utc)) == 23 * 3600


class TestDeleteAccount:
    def test_person_deletes_everything(self):
        ph, h, sid = accepted_pair()
        try:
            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Ciao", "share_identity": True}, headers=h)
            pid = person_id(h)
            assert requests.post(f"{API}/persons/me/delete", json={"confirm": False}, headers=h).status_code == 400
            assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
            assert db.persons.find_one({"_id": ObjectId(pid)}) is None
            assert db.sessions.find_one({"_id": ObjectId(sid)}) is None
            assert db.messages.count_documents({"session_id": sid}) == 0
            assert requests.get(f"{API}/persons/me", headers=h).status_code == 401
            # lo psicologo non vede più la richiesta
            assert all(x["id"] != sid for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"])
        finally:
            pause(ph)

    def test_audio_draft_deleted_with_account(self):
        h = new_person("TEST_RetDelAudio")
        sid = audio_story(h)
        requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h)
        assert db["audio.files"].count_documents({"metadata.session_id": sid}) == 0

    def test_psychologist_deletes_account(self):
        ph, h, sid = accepted_pair()
        requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
        requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Ciao", "share_identity": True}, headers=h)
        psy_id = requests.get(f"{API}/psy/me", headers=ph).json()["id"]
        assert requests.post(f"{API}/psy/me/delete", json={"password": "sbagliata"}, headers=ph).status_code == 400
        r = requests.post(f"{API}/psy/me/delete", json={"password": PASSWORD}, headers=ph)
        assert r.status_code == 200 and r.json()["closed_requests"] == 1
        assert db.psychologists.find_one({"_id": ObjectId(psy_id)}) is None
        assert db.messages.count_documents({"session_id": sid}) == 0
        assert requests.get(f"{API}/psy/me", headers=ph).status_code == 401
        # la persona può scegliere un altro professionista
        m = requests.get(f"{API}/sessions/current", headers=h).json()["match"]
        assert m["status"] == "ended" and m["ended_at"] and psy_id in m["tried_ids"]
        assert requests.get(f"{API}/sessions/{sid}/chat", headers=h).status_code == 409
        assert requests.put(f"{API}/sessions/{sid}/choices", json={"themes": ["ansia e preoccupazioni"], "mode": "online"}, headers=h).status_code == 200

    def test_register_email_free_again(self):
        r, email = register()
        h = {"Authorization": f"Bearer {r.json()['token']}"}
        assert requests.post(f"{API}/psy/me/delete", json={"password": PASSWORD}, headers=h).status_code == 200
        assert db.psychologists.find_one({"email": email}) is None


class TestTokenRenewal:
    def test_me_returns_fresh_token(self):
        h = new_person("TEST_RetToken")
        tok = requests.get(f"{API}/persons/me", headers=h).json()["token"]
        # l'accesso dura quanto serve per ritrovare l'account, non 30 giorni come il racconto
        assert jwt.decode(tok, options={"verify_signature": False})["exp"] > (datetime.now(timezone.utc) + timedelta(days=360)).timestamp()
        assert tok and requests.get(f"{API}/persons/me", headers={"Authorization": f"Bearer {tok}"}).status_code == 200


class TestUnreadableStory:
    def test_does_not_stop_the_others(self):
        """Un racconto che non si riesce a decifrare si cancella lo stesso, e non ferma la cancellazione degli altri."""
        bad, good = new_person("TEST_Illeggibile"), new_person("TEST_Leggibile")
        ids = []
        for h in (bad, good):
            sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
            requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "TEST_parte", "start_s": 0}, headers=h)
            ids.append(ObjectId(sid))
        db.sessions.update_many({"_id": {"$in": ids}}, {"$set": {"created_at": ago(40)}})
        # Cifrato con una chiave che non è la nostra, più una parte in chiaro: il controllo prova a leggerlo
        broken = "enc1:" + Fernet(Fernet.generate_key()).encrypt(b"TEST").decode()
        db.sessions.update_one({"_id": ids[0]}, {"$set": {"text_parts.0.text": broken}})
        assert run_sweep()["stories"] >= 2
        assert db.sessions.count_documents({"_id": {"$in": ids}}) == 0

    def test_account_can_be_deleted(self):
        h = new_person("TEST_Illeggibile2")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "TEST_parte", "start_s": 0}, headers=h)
        broken = "enc1:" + Fernet(Fernet.generate_key()).encrypt(b"TEST").decode()
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"text_parts.0.text": broken}})
        assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
        assert not db.sessions.find_one({"_id": ObjectId(sid)})
