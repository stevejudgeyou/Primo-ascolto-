# Secondo codice per il pannello di amministrazione
import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import jwt
import pytest
import requests
from pymongo import AsyncMongoClient, MongoClient

import admin_2fa as tfa
import admin_psy
import demo
from conftest import API
from psy import check_password
from test_admin import ADMIN_EMAIL, ADMIN_PW, password_step
from test_psy import auth

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def post(path, body, h=None):
    return requests.post(f"{API}/admin{path}", json=body, headers=h)


def doc():
    return db.admins.find_one({"email": ADMIN_EMAIL})


def login():
    r = post("/login", {"email": ADMIN_EMAIL, "password": ADMIN_PW})
    assert r.status_code == 200 and "token" not in r.json(), r.text
    return r.json()


def enrolled():
    """Attiva da zero. Restituisce (chiave, risposta con token e codici di riserva)."""
    ticket = password_step()
    secret = post("/2fa/setup", {"ticket": ticket}).json()["secret"]
    r = post("/2fa/enable", {"ticket": ticket, "code": tfa.totp(secret, tfa.current_step())})
    assert r.status_code == 200, r.text
    return secret, r.json()


def fresh_code(secret):
    """Un codice non ancora usato, senza aspettare 30 secondi veri."""
    db.admins.update_one({"email": ADMIN_EMAIL}, {"$set": {"totp.last_step": 0}})
    return tfa.totp(secret, tfa.current_step())


def wrong_code(secret):
    near = {tfa.totp(secret, tfa.current_step() + d) for d in range(-3, 4)}
    return next(c for c in ("000000", "111111", "222222", "333333", "444444", "555555", "666666", "777777") if c not in near)


class TestCodes:
    # Valori ufficiali dell'RFC 6238 (SHA1), ultime 6 cifre: garantiscono che le app dei codici diano lo stesso risultato
    @pytest.mark.parametrize("at,code", [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (20000000000, "353130")])
    def test_rfc_values(self, at, code):
        secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
        assert tfa.totp(secret, at // 30) == code
        assert tfa.matching_step(secret, f"{code[:3]} {code[3:]}", at=at) == at // 30
        assert tfa.matching_step(secret, code, at=at + 30) is not None  # orologio un po' indietro
        assert tfa.matching_step(secret, code, at=at + 90) is None
        assert tfa.matching_step(secret, code, after=at // 30, at=at) is None  # già usato

    def test_strange_input_refused(self):
        for code in ("", "12345", "1234567", "abcdef", "١٢٣٤٥٦", "²²²²²²"):
            assert tfa.matching_step("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", code) is None
            assert tfa.recovery_fingerprint(code) is None


class TestSetup:
    def test_password_alone_does_not_open_the_panel(self):
        ticket = password_step()
        assert requests.get(f"{API}/admin/stats", headers=auth(ticket)).status_code == 401
        assert post("/login/code", {"ticket": ticket, "code": "123456"}).status_code == 401
        s = post("/2fa/setup", {"ticket": ticket}).json()
        assert s["uri"].startswith("otpauth://totp/AscoltaMente:") and s["secret"] in s["uri"]
        assert len(s["qr"]) == len(s["qr"][0]) and set("".join(s["qr"])) == {"0", "1"}
        # la pagina ricaricata riceve la stessa chiave
        assert post("/2fa/setup", {"ticket": ticket}).json()["secret"] == s["secret"]
        assert post("/2fa/enable", {"ticket": ticket, "code": wrong_code(s["secret"])}).status_code == 400
        assert "totp" not in doc()

    def test_enable_and_what_is_saved(self):
        secret, r = enrolled()
        assert requests.get(f"{API}/admin/stats", headers=auth(r["token"])).status_code == 200
        assert len(set(r["recovery_codes"])) == 8 and r["recovery_codes_left"] == 8
        saved = str(doc())
        assert secret not in saved
        assert not any(c in saved or c.replace("-", "") in saved for c in r["recovery_codes"])

    def test_two_setups_never_share_the_key(self):
        """Chi conosce la password non può vedere la chiave che sto mettendo sul telefono."""
        mine = password_step()
        secret = post("/2fa/setup", {"ticket": mine}).json()["secret"]
        other = login()["ticket"]
        assert post("/2fa/setup", {"ticket": other}).json()["secret"] != secret
        assert post("/2fa/enable", {"ticket": mine, "code": tfa.totp(secret, tfa.current_step())}).status_code == 409
        # e quando uno dei due attiva, l'altro passaggio non vale più
        secret = post("/2fa/setup", {"ticket": mine}).json()["secret"]
        assert post("/2fa/enable", {"ticket": mine, "code": tfa.totp(secret, tfa.current_step())}).status_code == 200
        assert post("/2fa/setup", {"ticket": other}).status_code == 401

    def test_sessions_opened_before_this_change_are_refused(self):
        enrolled()
        old = {"sub": str(doc()["_id"]), "role": "admin", "exp": datetime.now(timezone.utc) + timedelta(hours=1)}
        token = jwt.encode(old, os.environ["JWT_SECRET"], algorithm="HS256")
        assert requests.get(f"{API}/admin/stats", headers=auth(token)).status_code == 401


class TestLogin:
    def test_code_works_once(self):
        secret, _ = enrolled()
        step = login()
        assert step["step"] == "code"
        assert requests.get(f"{API}/admin/stats", headers=auth(step["ticket"])).status_code == 401
        assert post("/2fa/setup", {"ticket": step["ticket"]}).status_code == 401  # con la sola password non si cambia telefono
        code = fresh_code(secret)
        r = post("/login/code", {"ticket": step["ticket"], "code": code})
        assert r.status_code == 200 and requests.get(f"{API}/admin/me", headers=auth(r.json()["token"])).status_code == 200
        assert post("/login/code", {"ticket": step["ticket"], "code": code}).status_code == 400

    def test_recovery_code_works_once(self):
        _, r = enrolled()
        code = r["recovery_codes"][0].lower().replace("-", " ")
        ticket = login()["ticket"]
        ok = post("/login/code", {"ticket": ticket, "code": code})
        assert ok.status_code == 200 and ok.json()["recovery_codes_left"] == 7
        assert post("/login/code", {"ticket": ticket, "code": code}).status_code == 400

    def test_lock_and_longer_waits(self):
        secret, _ = enrolled()
        ticket, bad = login()["ticket"], wrong_code(secret)
        for i in range(4):
            assert post("/login/code", {"ticket": ticket, "code": bad}).status_code == 400
            login()  # rimettere la password giusta non azzera il conteggio
        assert post("/login/code", {"ticket": ticket, "code": bad}).status_code == 400
        assert post("/login/code", {"ticket": ticket, "code": fresh_code(secret)}).status_code == 429
        assert post("/login", {"email": ADMIN_EMAIL, "password": ADMIN_PW}).status_code == 429
        # passata l'attesa si riprova; al secondo blocco l'attesa raddoppia
        db.admins.update_one({"email": ADMIN_EMAIL}, {"$set": {"locked_until": None}})
        for _ in range(5):
            post("/login/code", {"ticket": ticket, "code": bad})
        left = datetime.fromisoformat(doc()["locked_until"]) - datetime.now(timezone.utc)
        assert timedelta(minutes=29) < left <= timedelta(minutes=30)
        db.admins.update_one({"email": ADMIN_EMAIL}, {"$set": {"locked_until": None}})
        assert post("/login/code", {"ticket": ticket, "code": fresh_code(secret)}).status_code == 200
        assert doc()["code_locks"] == 0

    def test_many_requests_together_do_not_bypass_the_limit(self):
        secret, _ = enrolled()
        ticket, bad = login()["ticket"], wrong_code(secret)
        with ThreadPoolExecutor(20) as ex:
            codes = [r.status_code for r in ex.map(lambda _: post("/login/code", {"ticket": ticket, "code": bad}), range(20))]
        assert codes.count(400) <= 5 and codes.count(429) >= 15

    def test_same_code_together_opens_once(self):
        secret, r = enrolled()
        for code in (fresh_code(secret), r["recovery_codes"][3]):
            ticket = login()["ticket"]
            with ThreadPoolExecutor(4) as ex:
                codes = [x.status_code for x in ex.map(lambda _: post("/login/code", {"ticket": ticket, "code": code}), range(4))]
            assert codes.count(200) == 1


class TestManage:
    def test_new_recovery_codes(self):
        secret, r = enrolled()
        h = auth(r["token"])
        assert post("/2fa/recovery-codes", {"code": wrong_code(secret)}, h).status_code == 400
        new = post("/2fa/recovery-codes", {"code": fresh_code(secret)}, h).json()["recovery_codes"]
        assert len(new) == 8 and not set(new) & set(r["recovery_codes"])
        ticket = login()["ticket"]
        assert post("/login/code", {"ticket": ticket, "code": r["recovery_codes"][0]}).status_code == 400
        assert post("/login/code", {"ticket": ticket, "code": new[0]}).status_code == 200

    def test_change_phone(self):
        old, r = enrolled()
        h = auth(r["token"])
        assert post("/2fa/change-phone", {"code": wrong_code(old)}, h).status_code == 400
        ticket = post("/2fa/change-phone", {"code": r["recovery_codes"][0]}, h).json()["ticket"]
        new = post("/2fa/setup", {"ticket": ticket}).json()["secret"]
        assert new != old
        # finché non confermo, vale ancora il vecchio
        assert post("/login/code", {"ticket": login()["ticket"], "code": fresh_code(old)}).status_code == 200
        ok = post("/2fa/enable", {"ticket": ticket, "code": tfa.totp(new, tfa.current_step())})
        assert ok.status_code == 200
        assert requests.get(f"{API}/admin/me", headers=h).status_code == 401  # i vecchi accessi si chiudono
        assert post("/login/code", {"ticket": login()["ticket"], "code": fresh_code(old)}).status_code == 400
        assert post("/login/code", {"ticket": login()["ticket"], "code": fresh_code(new)}).status_code == 200

    def test_new_password_keeps_the_code_and_closes_sessions(self, monkeypatch):
        _, r = enrolled()
        monkeypatch.setenv("ADMIN_PASSWORD", ADMIN_PW)
        assert admin_psy.main(["x", "crea-admin", ADMIN_EMAIL]) == 0
        assert requests.get(f"{API}/admin/me", headers=auth(r["token"])).status_code == 401
        assert login()["step"] == "code"

    def test_reset_from_command_line(self):
        _, r = enrolled()
        assert admin_psy.main(["x", "azzera-codice", "nessuno@example.com"]) == 1
        assert admin_psy.main(["x", "azzera-codice", ADMIN_EMAIL]) == 0
        assert requests.get(f"{API}/admin/me", headers=auth(r["token"])).status_code == 401
        assert login()["step"] == "setup"
        assert "recovery_codes" not in doc()


class TestDemoSeed:
    EMAIL = "test_demo_admin@example.com"

    def seed(self):
        async def run():
            c = AsyncMongoClient(os.environ["MONGO_URL"])
            await demo.seed_admin(c[os.environ["DB_NAME"]])
            await c.close()

        asyncio.run(run())
        return db.admins.find_one({"email": self.EMAIL})

    def test_restart_and_reset(self, monkeypatch):
        db.admins.delete_one({"email": self.EMAIL})
        monkeypatch.setenv("DEMO_MODE", "true")
        monkeypatch.setenv("DEMO_ADMIN_EMAIL", self.EMAIL)
        monkeypatch.setenv("DEMO_ADMIN_PASSWORD", "password-numero-1")
        monkeypatch.delenv("DEMO_ADMIN_RESET_2FA", raising=False)
        try:
            first = self.seed()
            on = {"totp": {"secret": "x", "last_step": 1}, "locked_until": "2999-01-01T00:00:00+00:00"}
            db.admins.update_one({"email": self.EMAIL}, {"$set": on})
            d = self.seed()  # un riavvio non cambia niente
            assert d["sv"] == first["sv"] and d["totp"] and d["locked_until"] == on["locked_until"]
            monkeypatch.setenv("DEMO_ADMIN_PASSWORD", "password-numero-2")
            d = self.seed()
            assert check_password("password-numero-2", d["password_hash"])
            assert d["totp"] and d["locked_until"] is None and d["sv"] == first["sv"] + 1
            monkeypatch.setenv("DEMO_ADMIN_RESET_2FA", "25 dicembre")
            assert "totp" not in self.seed()
            db.admins.update_one({"email": self.EMAIL}, {"$set": on})
            assert self.seed()["totp"]  # lo stesso testo non azzera di nuovo a ogni riavvio
            monkeypatch.setenv("DEMO_ADMIN_RESET_2FA", "26 dicembre")
            d = self.seed()
            assert "totp" not in d and d["locked_until"] is None
        finally:
            db.admins.delete_one({"email": self.EMAIL})
