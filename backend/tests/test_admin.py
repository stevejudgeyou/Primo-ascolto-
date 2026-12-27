# Step 11: il pannello di Stefano
import os
from datetime import datetime, timedelta, timezone

import requests
from bson import ObjectId
from pymongo import MongoClient

import admin_psy
from admin_2fa import current_step, totp
from conftest import API
from test_choices import confirmed_story
from test_chat import IDENTITY, accepted_pair
from test_psy import auth, register
from test_requests import THEME, pause, story_to, verified_psy
from test_story_api import new_person

ADMIN_EMAIL, ADMIN_PW = "test_admin@example.com", "password-admin-di-prova"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def admin():
    """Accesso completo: password, poi attivazione del secondo codice (sempre da zero)."""
    ticket = password_step()
    secret = requests.post(f"{API}/admin/2fa/setup", json={"ticket": ticket}).json()["secret"]
    r = requests.post(f"{API}/admin/2fa/enable", json={"ticket": ticket, "code": totp(secret, current_step())})
    assert r.status_code == 200, r.text
    return auth(r.json()["token"])


def password_step():
    os.environ["ADMIN_PASSWORD"] = ADMIN_PW
    try:
        assert admin_psy.main(["x", "crea-admin", ADMIN_EMAIL]) == 0
    finally:
        del os.environ["ADMIN_PASSWORD"]
    assert admin_psy.main(["x", "azzera-codice", ADMIN_EMAIL]) == 0
    r = requests.post(f"{API}/admin/login", json={"email": ADMIN_EMAIL.upper(), "password": ADMIN_PW})
    assert r.status_code == 200 and r.json()["step"] == "setup" and "token" not in r.json(), r.text
    return r.json()["ticket"]


def hours_ago(h):
    return (datetime.now(timezone.utc) - timedelta(hours=h)).isoformat()


class TestAdminAccess:
    def test_login_and_other_tokens_refused(self):
        a = admin()
        assert requests.get(f"{API}/admin/stats", headers=a).status_code == 200
        assert requests.post(f"{API}/admin/login", json={"email": ADMIN_EMAIL, "password": "sbagliata!!"}).status_code == 401
        assert requests.get(f"{API}/admin/stats").status_code == 401
        assert requests.get(f"{API}/admin/stats", headers=new_person("TEST_NotAdmin")).status_code == 401
        r, _ = register()
        assert requests.get(f"{API}/admin/stats", headers=auth(r.json()["token"])).status_code == 401
        # l'admin non è uno psicologo né una persona
        assert requests.get(f"{API}/psy/me", headers=a).status_code == 401
        assert requests.get(f"{API}/persons/me", headers=a).status_code == 401
        # nessuna registrazione admin dall'app
        assert requests.post(f"{API}/admin/register", json={"email": "x@example.com", "password": "x" * 12}).status_code in (404, 405)


class TestAdminPsychologists:
    def test_pending_verify_revoke(self):
        a = admin()
        r, email = register()
        pid = r.json()["psychologist"]["id"]
        lst = requests.get(f"{API}/admin/psychologists", headers=a).json()
        mine = [p for p in lst["psychologists"] if p["id"] == pid]
        assert mine and mine[0]["albo_number"] == "12345" and mine[0]["albo_region"] == "Emilia-Romagna" and lst["albo_url"]
        assert "password_hash" not in mine[0]
        d = requests.post(f"{API}/admin/psychologists/{pid}/verify", headers=a).json()
        assert d["albo_verified"] is True and d["verified_at"]
        assert any(p["id"] == pid for p in requests.get(f"{API}/admin/psychologists?status=verified", headers=a).json()["psychologists"])
        assert requests.get(f"{API}/psy/me", headers=auth(r.json()["token"])).json()["albo_verified"] is True
        d = requests.post(f"{API}/admin/psychologists/{pid}/revoke", headers=a).json()
        assert d["albo_verified"] is False
        assert requests.post(f"{API}/admin/psychologists/demo-01/verify", headers=a).status_code == 404
        requests.patch(f"{API}/psy/me", json={"active": False}, headers=auth(r.json()["token"]))

    def test_psychotherapist_shown_only_after_check(self):
        """Lo dichiara lo psicologo, ma le persone lo vedono solo dopo il controllo sull'Albo."""
        a = admin()
        h, pid = verified_psy()
        url = f"{API}/admin/psychologists/{pid}/psychotherapist"
        to_check = lambda: requests.get(f"{API}/admin/stats", headers=a).json()["psychologists"]["psychotherapists_to_check"]  # noqa: E731

        def shown():
            p = new_person("TEST_Psicoter")
            sid = confirmed_story(p)
            requests.put(f"{API}/sessions/{sid}/choices", json={"themes": [THEME], "mode": "online", "max_budget_eur": None}, headers=p)
            m = requests.post(f"{API}/sessions/{sid}/match", headers=p).json()["match"]
            return [x["psychologist"]["psychotherapist"] for x in m["proposals"] if x["psychologist"]["id"] == pid]

        try:
            assert requests.post(url, json={"confirmed": True}, headers=a).status_code == 409  # non lo dichiara
            before = to_check()
            d = requests.patch(f"{API}/psy/me", json={"psychotherapist": True}, headers=h).json()
            assert d["psychotherapist"] is True and d["psychotherapist_verified"] is False
            assert d["albo_verified"] is True  # l'iscrizione all'Albo resta verificata
            assert to_check() == before + 1
            assert shown() == [False]
            # non può confermarsi da solo
            requests.patch(f"{API}/psy/me", json={"psychotherapist_verified": True}, headers=h)
            assert requests.get(f"{API}/psy/me", headers=h).json()["psychotherapist_verified"] is False
            assert requests.post(url, json={"confirmed": True}, headers=h).status_code == 401
            assert requests.post(url, json={"confirmed": True}, headers=a).json()["psychotherapist_verified"] is True
            assert shown() == [True]
            # la conferma resta se cambia altro, cade se cambia il nome o l'Albo
            assert requests.patch(f"{API}/psy/me", json={"fee_eur": 1}, headers=h).json()["psychotherapist_verified"] is True
            d = requests.patch(f"{API}/psy/me", json={"albo_number": "77777"}, headers=h).json()
            assert d["psychotherapist"] is True and d["psychotherapist_verified"] is False
            d = requests.post(url, json={"confirmed": False}, headers=a).json()
            assert d["psychotherapist"] is False and d["psychotherapist_verified"] is False
        finally:
            pause(h)


class TestAdminStats:
    def test_counts_and_no_personal_data(self):
        a = admin()
        s = requests.get(f"{API}/admin/stats", headers=a).json()
        for k in ("persons", "stories", "requests", "psychologists", "alerts"):
            assert k in s
        assert set(s["requests"]) == {"pending", "accepted", "declined", "expired"}
        text = str(s)
        assert "TEST_" not in text and "Rossi" not in text  # niente alias né dati delle persone

    def test_alert_priority_request_without_answer(self):
        a = admin()
        ph, pid = verified_psy()
        try:
            _, sid, _ = story_to(pid, parts=("Mi sento confuso su chi sono.", "A volte penso di farla finita."), exclude=None)
            name = requests.get(f"{API}/psy/me", headers=ph).json()["name"]
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.chosen_at": hours_ago(13)}})
            alerts = requests.get(f"{API}/admin/stats", headers=a).json()["alerts"]
            mine = [x for x in alerts if x["kind"] == "priority_request" and x["hours"] == 13 and x["psychologist"] == name]
            assert mine
            requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
            alerts = requests.get(f"{API}/admin/stats", headers=a).json()["alerts"]
            assert not [x for x in alerts if x["kind"] == "priority_request" and x["since"] == mine[0]["since"]]
        finally:
            pause(ph)

    def test_alert_urgent_message_unread(self):
        a = admin()
        ph, h, sid = accepted_pair()
        try:
            requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
            requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Penso di farla finita.", "share_identity": True}, headers=h)
            old = hours_ago(14)
            db.messages.update_one({"session_id": sid, "sender": "person"}, {"$set": {"created_at": old}})
            alerts = requests.get(f"{API}/admin/stats", headers=a).json()["alerts"]
            assert any(x["kind"] == "urgent_message" and x["since"] == old for x in alerts)
            requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph)  # lo psicologo legge
            alerts = requests.get(f"{API}/admin/stats", headers=a).json()["alerts"]
            assert not any(x["kind"] == "urgent_message" and x["since"] == old for x in alerts)
        finally:
            pause(ph)
