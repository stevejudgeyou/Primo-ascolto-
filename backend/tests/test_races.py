# Race checks: parallel requests for the same person
import concurrent.futures
import os

import requests
from pymongo import MongoClient

from conftest import API

SIG = {"paths": ["M10,10 L20,20"], "width": 320.0, "height": 180.0}


def test_parallel_create_single_draft():
    tok = requests.post(f"{API}/persons", json={"alias": "TEST_Race", "age_confirmed": True}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    v = requests.get(f"{API}/consent/current").json()["version"]
    requests.post(f"{API}/persons/me/consent", json={"version": v, "signature": SIG}, headers=h)
    pid = requests.get(f"{API}/persons/me", headers=h).json()["id"]
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        res = list(ex.map(lambda m: requests.post(f"{API}/sessions", json={"mode": m}, headers=h), ["text", "audio"] * 4))
    ids = {r.json()["id"] for r in res if r.status_code == 200}
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    n = db.sessions.count_documents({"person_id": pid})
    print("distinct ids returned:", len(ids), "sessions in db:", n)
    assert n == 1
    assert len(ids) == 1
