# Notifiche sul telefono: avvisi generici, mai il contenuto (PUSH_PROVIDER=fake li salva in fake_push)
import os
import secrets
import time

import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API
from test_chat import IDENTITY
from test_requests import pause, story_to, verified_psy
from test_story_api import new_person

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
SECRET_WORDS = ("confuso", "Grazie di cuore", "Buongiorno Luna", "TEST_Req", "Rossi")


def new_token() -> str:
    return f"ExponentPushToken[{secrets.token_urlsafe(16)}]"


def pushes(token, n=1, timeout=5.0):
    """Gli avvisi partono in sottofondo: aspetta che arrivino."""
    end = time.time() + timeout
    while time.time() < end:
        docs = list(db.fake_push.find({"tokens": token}).sort("created_at", 1))
        if len(docs) >= n:
            return docs
        time.sleep(0.1)
    return list(db.fake_push.find({"tokens": token}).sort("created_at", 1))


def assert_generic(docs):
    for d in docs:
        text = f"{d['title']} {d['body']} {d['url']}"
        for w in SECRET_WORDS:
            assert w not in text, (w, text)


class TestTokens:
    def test_register_validate_remove(self):
        h = new_person("TEST_Push")
        t = new_token()
        assert requests.put(f"{API}/persons/me/push-token", json={"token": "ciao"}, headers=h).status_code == 400
        assert requests.put(f"{API}/persons/me/push-token", json={"token": t}).status_code == 401
        assert requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h).status_code == 200
        assert requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h).status_code == 200
        assert db.persons.count_documents({"push_tokens": t}) == 1
        assert db.persons.find_one({"push_tokens": t})["push_tokens"].count(t) == 1  # niente doppioni
        assert requests.post(f"{API}/persons/me/push-token/remove", json={"token": t}, headers=h).status_code == 200
        assert db.persons.count_documents({"push_tokens": t}) == 0

    def test_same_phone_moves_to_new_account(self):
        # Chi cambia account sullo stesso telefono non riceve più gli avvisi del vecchio account
        h1, h2 = new_person("TEST_Push1"), new_person("TEST_Push2")
        ph, _ = verified_psy()
        try:
            t = new_token()
            requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h1)
            requests.put(f"{API}/psy/me/push-token", json={"token": t}, headers=ph)
            assert db.persons.count_documents({"push_tokens": t}) == 0
            assert db.psychologists.count_documents({"push_tokens": t}) == 1
            requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h2)
            assert db.psychologists.count_documents({"push_tokens": t}) == 0
            assert db.persons.count_documents({"push_tokens": t}) == 1
        finally:
            pause(ph)

    def test_tokens_not_in_api_answers(self):
        ph, _ = verified_psy()
        try:
            t = new_token()
            requests.put(f"{API}/psy/me/push-token", json={"token": t}, headers=ph)
            assert t not in requests.get(f"{API}/psy/me", headers=ph).text
        finally:
            pause(ph)


class TestNotices:
    def test_whole_flow_sends_only_generic_notices(self):
        ph, pid = verified_psy()
        try:
            tp = new_token()
            assert requests.put(f"{API}/psy/me/push-token", json={"token": tp}, headers=ph).status_code == 200
            h, sid, _ = story_to(pid)
            got = pushes(tp, 1)
            assert [d["notice"] for d in got] == ["psy_new_request"]

            tq = new_token()
            requests.put(f"{API}/persons/me/push-token", json={"token": tq}, headers=h)
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 200
            assert [d["notice"] for d in pushes(tq, 1)] == ["person_update"]

            requests.post(f"{API}/psy/requests/{sid}/chat", json={"text": "Buongiorno Luna, ho letto."}, headers=ph)
            assert [d["notice"] for d in pushes(tq, 2)][-1] == "person_new_message"

            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Grazie di cuore", "share_identity": True}, headers=h)
            assert [d["notice"] for d in pushes(tp, 2)][-1] == "psy_new_message"

            # messaggio che fa scattare il controllo del pericolo: avviso urgente, sempre senza testo
            requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Non ce la faccio più, voglio farla finita"}, headers=h)
            assert [d["notice"] for d in pushes(tp, 3)][-1] == "psy_urgent_message"

            all_docs = pushes(tp, 3) + pushes(tq, 2)
            assert_generic(all_docs)
            for d in all_docs:
                assert "farla finita" not in d["body"] and "psicolog" not in (d["body"] if d["notice"].startswith("person") else "")
        finally:
            pause(ph)

    def test_decline_sends_neutral_notice(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            tq = new_token()
            requests.put(f"{API}/persons/me/push-token", json={"token": tq}, headers=h)
            r = requests.post(f"{API}/psy/requests/{sid}/decline", json={"reason": "agenda piena"}, headers=ph)
            assert r.status_code == 200
            got = pushes(tq, 1)
            assert [d["notice"] for d in got] == ["person_update"] and "agenda" not in got[0]["body"]
        finally:
            pause(ph)

    def test_no_phone_no_notice_and_action_still_works(self):
        ph, pid = verified_psy()
        try:
            before = db.fake_push.count_documents({})
            h, sid, _ = story_to(pid)
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 200
            time.sleep(0.5)
            assert db.fake_push.count_documents({}) == before
        finally:
            pause(ph)

    def test_deleting_account_removes_phone(self):
        h = new_person("TEST_PushDel")
        t = new_token()
        requests.put(f"{API}/persons/me/push-token", json={"token": t}, headers=h)
        assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
        assert db.persons.count_documents({"push_tokens": t}) == 0


class TestExpoSender:
    """Prova l'invio vero verso Expo con una risposta finta (nessuna chiamata in rete)."""

    def test_payload_and_dead_phone_removed(self, monkeypatch):
        import asyncio
        import json

        import httpx
        from pymongo import AsyncMongoClient

        import push

        sent = {}

        def handler(request: httpx.Request) -> httpx.Response:
            sent["url"] = str(request.url)
            sent["body"] = json.loads(request.content)
            return httpx.Response(200, json={"data": [
                {"status": "ok", "id": "x"},
                {"status": "error", "message": "gone", "details": {"error": "DeviceNotRegistered"}},
            ]})

        real_client = httpx.AsyncClient
        monkeypatch.setattr(push.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
        monkeypatch.setenv("PUSH_PROVIDER", "expo")

        h = new_person("TEST_PushExpo")
        alive, dead = new_token(), new_token()
        requests.put(f"{API}/persons/me/push-token", json={"token": alive}, headers=h)
        requests.put(f"{API}/persons/me/push-token", json={"token": dead}, headers=h)
        pid = str(db.persons.find_one({"push_tokens": alive})["_id"])

        async def run():
            client = AsyncMongoClient(os.environ["MONGO_URL"])
            try:
                await push.notify(client[os.environ["DB_NAME"]], "person", pid, "person_new_message")
            finally:
                await client.close()

        asyncio.run(run())
        assert sent["url"] == push.EXPO_URL
        assert [m["to"] for m in sent["body"]] == [alive, dead]
        assert sent["body"][0]["body"] == push.NOTICES["person_new_message"]["body"]
        assert sent["body"][0]["data"] == {"url": "/story/match"}  # nessun id o dato della persona
        assert db.persons.find_one({"_id": ObjectId(pid)})["push_tokens"] == [alive]
