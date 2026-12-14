# Password dimenticata (psicologi)
import os
import re
from datetime import datetime, timedelta, timezone

import requests
from pymongo import MongoClient

from conftest import API
from test_psy import PASSWORD, auth, register

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
NEW = "una-nuova-password-lunga"


def last_link(email):
    mail = db.fake_outbox.find_one({"to": email}, sort=[("created_at", -1)])
    assert mail, "nessuna email"
    return re.search(r"token=([\w\-]+)", mail["text"]).group(1)


def forgot(email):
    return requests.post(f"{API}/psy/password/forgot", json={"email": email})


class TestReset:
    def test_full_flow(self):
        r, email = register()
        old = auth(r.json()["token"])
        assert forgot(email.upper()).status_code == 200
        token = last_link(email)
        assert db.psychologists.find_one({"email": email})["reset"]["hash"] != token  # salvato solo l'hash
        assert requests.post(f"{API}/psy/password/reset", json={"token": token, "new": "corta"}).status_code == 422
        assert requests.post(f"{API}/psy/password/reset", json={"token": token, "new": NEW}).status_code == 200
        # il link vale una volta sola
        assert requests.post(f"{API}/psy/password/reset", json={"token": token, "new": NEW}).status_code == 400
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD}).status_code == 401
        login = requests.post(f"{API}/psy/login", json={"email": email, "password": NEW})
        assert login.status_code == 200
        # il vecchio accesso non vale più, il nuovo sì
        assert requests.get(f"{API}/psy/me", headers=old).status_code == 401
        assert requests.get(f"{API}/psy/me", headers=auth(login.json()["token"])).status_code == 200

    def test_same_answer_for_unknown_email(self):
        a = forgot("nessuno-qui@example.com")
        r, email = register()
        b = forgot(email)
        assert a.status_code == b.status_code == 200 and a.json() == b.json()
        assert db.fake_outbox.count_documents({"to": "nessuno-qui@example.com"}) == 0

    def test_expired_and_cooldown(self):
        r, email = register()
        forgot(email)
        forgot(email)  # subito dopo: nessuna seconda email
        assert db.fake_outbox.count_documents({"to": email}) == 1
        token = last_link(email)
        past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
        db.psychologists.update_one({"email": email}, {"$set": {"reset.expires_at": past}})
        assert requests.post(f"{API}/psy/password/reset", json={"token": token, "new": NEW}).status_code == 400

    def test_unlocks_account(self):
        r, email = register()
        for _ in range(5):
            requests.post(f"{API}/psy/login", json={"email": email, "password": "sbagliata-sbagliata"})
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD}).status_code == 429
        forgot(email)
        requests.post(f"{API}/psy/password/reset", json={"token": last_link(email), "new": NEW})
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": NEW}).status_code == 200
