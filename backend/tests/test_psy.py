# Step 8: area per gli psicologi
import os
import uuid

import requests
from pymongo import MongoClient

import admin_psy
from conftest import API
from test_choices import confirmed_story
from test_story_api import new_person

PROFILE = {
    "name": "Dott.ssa TEST Prova",
    "gender": "donna",
    "albo_number": "12345",
    "albo_region": "Emilia-Romagna",
    "themes": ["identità e orientamento"],
    "modes": ["online", "di persona"],
    "city": " Bologna ",
    "fee_eur": 55,
    "bio": "Profilo usato dai test.",
}
PASSWORD = "una-password-lunga"
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def register(**over):
    email = f"test_{uuid.uuid4().hex[:10]}@example.com"
    body = {**PROFILE, "email": email.upper(), "password": PASSWORD, "privacy_accepted": True, **over}
    r = requests.post(f"{API}/psy/register", json=body)
    return r, email


def auth(token):
    return {"Authorization": f"Bearer {token}"}


class TestRegisterLogin:
    def test_register_pending_and_login(self):
        r, email = register()
        assert r.status_code == 201, r.text
        d = r.json()["psychologist"]
        assert d["email"] == email and d["albo_verified"] is False and d["city"] == "Bologna"
        assert "password_hash" not in d and "password" not in d
        r = requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD})
        assert r.status_code == 200 and r.json()["token"]
        assert requests.get(f"{API}/psy/me", headers=auth(r.json()["token"])).json()["email"] == email

    def test_duplicate_email(self):
        _, email = register()
        r, _ = register(email=email)
        assert r.status_code == 409

    def test_validation(self):
        assert register(password="corta")[0].status_code == 422
        assert register(privacy_accepted=False)[0].status_code == 400
        assert register(email="non-una-email")[0].status_code == 400
        assert register(albo_region="Atlantide")[0].status_code == 400
        assert register(themes=["astrologia"])[0].status_code == 400
        assert register(modes=["di persona"], city="")[0].status_code == 400

    def test_wrong_password_same_message_and_lock(self):
        _, email = register()
        r1 = requests.post(f"{API}/psy/login", json={"email": email, "password": "sbagliata!!"})
        r2 = requests.post(f"{API}/psy/login", json={"email": "nessuno@example.com", "password": "sbagliata!!"})
        assert r1.status_code == r2.status_code == 401 and r1.json() == r2.json()
        for _ in range(4):
            requests.post(f"{API}/psy/login", json={"email": email, "password": "sbagliata!!"})
        # dopo 5 errori è bloccato, anche con la password giusta
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD}).status_code == 429

    def test_person_token_is_not_psy_token(self):
        h = new_person("TEST_NotPsy")
        assert requests.get(f"{API}/psy/me", headers=h).status_code == 401
        r, _ = register()
        assert requests.get(f"{API}/persons/me", headers=auth(r.json()["token"])).status_code == 401


class TestProfile:
    def test_update_pause_and_albo_change_resets_verification(self):
        r, email = register()
        h = auth(r.json()["token"])
        admin_psy.main(["x", "approva", email])
        assert requests.get(f"{API}/psy/me", headers=h).json()["albo_verified"] is True
        d = requests.patch(f"{API}/psy/me", json={"fee_eur": 70, "modes": ["online"], "active": False}, headers=h).json()
        assert d["fee_eur"] == 70 and d["city"] is None and d["active"] is False and d["albo_verified"] is True
        d = requests.patch(f"{API}/psy/me", json={"albo_number": "99999"}, headers=h).json()
        assert d["albo_verified"] is False

    def test_name_change_resets_verification(self):
        """La verifica vale per quel nome: chi lo cambia torna in verifica e chi ricontrolla vede il nome di prima."""
        r, email = register()
        h = auth(r.json()["token"])
        name = r.json()["psychologist"]["name"]
        admin_psy.main(["x", "approva", email])
        # maiuscole e spazi non contano
        assert requests.patch(f"{API}/psy/me", json={"name": f" {name.upper()} "}, headers=h).json()["albo_verified"] is True
        d = requests.patch(f"{API}/psy/me", json={"name": "Dott. Tutt'Altro Nome"}, headers=h).json()
        assert d["albo_verified"] is False
        assert requests.get(f"{API}/psy/requests", headers=h).status_code == 403
        raw = db.psychologists.find_one({"email": email})
        assert raw["verified_as"]["name"] == name.upper() and raw["verified_as"]["albo_number"]
        # rimettere il nome di prima non basta: decide chi controlla
        assert requests.patch(f"{API}/psy/me", json={"name": name}, headers=h).json()["albo_verified"] is False
        admin_psy.main(["x", "approva", email])
        assert "verified_as" not in db.psychologists.find_one({"email": email})
        requests.patch(f"{API}/psy/me", json={"active": False}, headers=h)

    def test_change_password(self):
        r, email = register()
        h = auth(r.json()["token"])
        assert requests.post(f"{API}/psy/me/password", json={"current": "sbagliata", "new": "nuova-password-lunga"}, headers=h).status_code == 400
        other = auth(requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD}).json()["token"])
        r = requests.post(f"{API}/psy/me/password", json={"current": PASSWORD, "new": "nuova-password-lunga"}, headers=h)
        assert r.status_code == 200
        # gli accessi di prima non valgono più, neanche sugli altri dispositivi; chi ha cambiato resta dentro
        assert requests.get(f"{API}/psy/me", headers=other).status_code == 401
        assert requests.get(f"{API}/psy/me", headers=h).status_code == 401
        assert requests.get(f"{API}/psy/me", headers=auth(r.json()["token"])).status_code == 200
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": PASSWORD}).status_code == 401
        assert requests.post(f"{API}/psy/login", json={"email": email, "password": "nuova-password-lunga"}).status_code == 200


class TestMatchingOnlyVerified:
    def test_pending_hidden_then_verified_shown_then_paused_hidden(self):
        r, email = register()
        h = auth(r.json()["token"])
        my_id = r.json()["psychologist"]["id"]
        choices = {"themes": ["identità e orientamento"], "mode": "online", "max_budget_eur": None}

        def proposed():
            p = new_person("TEST_MatchPsy")
            sid = confirmed_story(p)
            requests.put(f"{API}/sessions/{sid}/choices", json=choices, headers=p)
            m = requests.post(f"{API}/sessions/{sid}/match", headers=p).json()["match"]
            return [x["psychologist"]["id"] for x in m["proposals"]]

        try:
            requests.patch(f"{API}/psy/me", json={"fee_eur": 0}, headers=h)  # tariffa più bassa: vince la parità
            assert my_id not in proposed()
            admin_psy.main(["x", "approva", email])
            assert my_id in proposed()
            requests.patch(f"{API}/psy/me", json={"active": False}, headers=h)
            assert my_id not in proposed()
        finally:
            requests.patch(f"{API}/psy/me", json={"active": False}, headers=h)
