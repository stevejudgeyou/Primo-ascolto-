# Codice per rientrare da un altro telefono (recovery.py)
import os
import re

import requests
from bson import ObjectId
from pymongo import MongoClient

from conftest import API
from recovery import fingerprint, new_code
from test_push import new_token
from test_story_api import new_person

db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def me(h):
    return requests.get(f"{API}/persons/me", headers=h)


def create(h):
    r = requests.post(f"{API}/persons/me/recovery-code", headers=h)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store", r.text
    return r.json()["code"]


def recover(code):
    return requests.post(f"{API}/persons/recover", json={"code": code})


def bearer(r):
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def test_code_shape_and_fingerprint():
    codes = {new_code() for _ in range(50)}
    assert len(codes) == 50 and all(re.fullmatch(r"([2-9A-HJKMNP-Z]{4}-){3}[2-9A-HJKMNP-Z]{4}", c) for c in codes)
    c = codes.pop()
    assert fingerprint(c) == fingerprint(" " + c.lower().replace("-", " ")) != fingerprint(new_code())
    assert fingerprint("") is fingerprint(c[:-1]) is fingerprint("0" * 16) is None


def test_other_phone_enters_and_old_one_is_out():
    h = new_person("TEST_Recovery")
    sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
    requests.put(f"{API}/persons/me/push-token", json={"token": new_token()}, headers=h)
    assert me(h).json()["recovery_code_at"] is None
    code = create(h)
    pid = me(h).json()["id"]
    assert me(h).json()["recovery_code_at"] and code not in me(h).text
    assert code not in str(db.persons.find_one({"_id": ObjectId(pid)})) and me(h).status_code == 200

    h2 = bearer(recover(code.lower().replace("-", " ")))
    got = me(h2).json()
    assert got["id"] == pid and got["current_session"]["id"] == sid
    assert me(h).status_code == 401  # il vecchio telefono è fuori
    assert db.persons.find_one({"_id": ObjectId(pid)})["push_tokens"] == []
    # anche il token rinnovato all'apertura funziona; il codice vale ancora
    assert me({"Authorization": f"Bearer {got['token']}"}).status_code == 200
    h3 = bearer(recover(code))
    assert me(h3).status_code == 200 and me(h2).status_code == 401


def test_new_code_cancels_the_old_one():
    h = new_person("TEST_Recovery2")
    old, new = create(h), create(h)
    assert recover(old).status_code == 404 and recover(new).status_code == 200


def test_wrong_code_and_deleted_account_same_answer():
    h = new_person("TEST_Recovery3")
    code = create(h)
    assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
    answers = [recover(c) for c in (code, new_code(), "ciao")]
    assert {(r.status_code, r.text) for r in answers} == {(404, answers[0].text)}


def test_needs_login_to_create():
    assert requests.post(f"{API}/persons/me/recovery-code").status_code == 401
