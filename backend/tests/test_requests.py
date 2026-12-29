# Step 9: la richiesta allo psicologo scelto
import os
from datetime import datetime, timedelta, timezone

import requests
from bson import ObjectId
from pymongo import MongoClient

import admin_psy
from conftest import API
from test_analysis import wait_analysis
from test_psy import auth, register
from test_review_risk import text_story
from test_story_api import AUDIO_BYTES, new_person
from test_transcription import wait_transcript

THEME = "identità e orientamento"
CHOICES = {"themes": [THEME], "mode": "online", "max_budget_eur": None}
db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]


def verified_psy():
    r, email = register(themes=[THEME], modes=["online"], city=None, fee_eur=0)
    h = auth(r.json()["token"])
    admin_psy.main(["x", "approva", email])
    return h, r.json()["psychologist"]["id"]


def story_to(psy_id, parts=("Mi sento confuso su chi sono.", "Questa parte la tolgo."), exclude=1):
    h = new_person("TEST_Req")
    sid, _ = text_story(h, list(parts))
    requests.post(f"{API}/sessions/{sid}/review", headers=h)
    if exclude is not None:
        requests.patch(f"{API}/sessions/{sid}/review/parts/{exclude}", json={"excluded": True}, headers=h)
    requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
    wait_analysis(h)
    requests.put(f"{API}/sessions/{sid}/choices", json=CHOICES, headers=h)
    m = requests.post(f"{API}/sessions/{sid}/match", headers=h).json()["match"]
    ids = [p["psychologist"]["id"] for p in m["proposals"]]
    assert psy_id in ids, ids
    url = f"{API}/sessions/{sid}/match/choose"
    # Senza la risposta alla domanda per tutti il racconto non parte
    assert requests.post(url, json={"psychologist_id": psy_id}, headers=h).status_code == 409
    requests.post(f"{API}/sessions/{sid}/safety", json={"answer": "no"}, headers=h)
    r = requests.post(url, json={"psychologist_id": psy_id}, headers=h)
    assert r.status_code == 200, r.text
    return h, sid, [i for i in ids if i != psy_id]


def audio_story_to(psy_id):
    """Racconto a voce: la persona corregge la prima parte della trascrizione, toglie l'ultima e sceglie."""
    h = new_person("TEST_ReqAudio")
    sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
    requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                  data={"duration_s": "60"}, headers=h)
    wait_transcript(h)
    parts = requests.post(f"{API}/sessions/{sid}/review", headers=h).json()["review"]["parts"]
    assert len(parts) >= 2
    url = f"{API}/sessions/{sid}/review/parts"
    requests.patch(f"{url}/{parts[0]['idx']}", json={"text": "Parola corretta da me."}, headers=h)
    requests.patch(f"{url}/{parts[-1]['idx']}", json={"excluded": True}, headers=h)
    requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
    wait_analysis(h)
    requests.put(f"{API}/sessions/{sid}/choices", json=CHOICES, headers=h)
    requests.post(f"{API}/sessions/{sid}/match", headers=h)
    requests.post(f"{API}/sessions/{sid}/safety", json={"answer": "no"}, headers=h)
    r = requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": psy_id}, headers=h)
    assert r.status_code == 200, r.text
    return h, sid, parts


def pause(h):
    requests.patch(f"{API}/psy/me", json={"active": False}, headers=h)


class TestRequests:
    def test_pending_request_and_story_without_removed_parts(self):
        ph, pid = verified_psy()
        try:
            h, sid, _ = story_to(pid)
            m = requests.get(f"{API}/sessions/current", headers=h).json()["match"]
            assert m["status"] == "pending" and m["expires_at"]
            lst = requests.get(f"{API}/psy/requests", headers=ph).json()["requests"]
            mine = [x for x in lst if x["id"] == sid]
            assert mine and mine[0]["alias"] == "TEST_Req" and mine[0]["status"] == "pending" and mine[0]["priority"] is False
            d = requests.get(f"{API}/psy/requests/{sid}", headers=ph).json()
            assert [p["text"] for p in d["story"]] == ["Mi sento confuso su chi sono."]
            assert d["analysis"] is not None and d["risk"]["keywords"] == []
        finally:
            pause(ph)

    def test_audio_transcript_visible_before_and_after_accept(self):
        ph, pid = verified_psy()
        try:
            _, sid, parts = audio_story_to(pid)
            expected = [(parts[0]["start_s"], "Parola corretta da me.")] + [(p["start_s"], p["text"]) for p in parts[1:-1]]
            for accept in (False, True):
                if accept:
                    assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 200
                d = requests.get(f"{API}/psy/requests/{sid}", headers=ph).json()
                assert d["mode_story"] == "audio"
                assert [(p["start_s"], p["text"]) for p in d["story"]] == expected
        finally:
            pause(ph)

    def test_only_chosen_and_verified_psychologist_can_read(self):
        ph, pid = verified_psy()
        try:
            _, sid, _ = story_to(pid)
            other, _ = verified_psy()
            pause(other)
            assert requests.get(f"{API}/psy/requests/{sid}", headers=other).status_code == 404
            r, _ = register()  # non verificato
            assert requests.get(f"{API}/psy/requests", headers=auth(r.json()["token"])).status_code == 403
            person = new_person("TEST_NotPsy2")
            assert requests.get(f"{API}/psy/requests", headers=person).status_code == 401
        finally:
            pause(ph)

    def test_accept(self):
        ph, pid = verified_psy()
        try:
            h, sid, others = story_to(pid)
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 200
            assert requests.post(f"{API}/psy/requests/{sid}/decline", json={}, headers=ph).status_code == 409
            assert requests.get(f"{API}/sessions/current", headers=h).json()["match"]["status"] == "accepted"
            assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": others[0]}, headers=h).status_code == 409
            assert requests.put(f"{API}/sessions/{sid}/choices", json=CHOICES, headers=h).status_code == 409
        finally:
            pause(ph)

    def test_decline_then_choose_another(self):
        ph, pid = verified_psy()
        try:
            h, sid, others = story_to(pid)
            assert others, "serve almeno un'altra opzione"
            assert requests.post(f"{API}/psy/requests/{sid}/decline", json={"reason": "agenda piena"}, headers=ph).status_code == 200
            m = requests.get(f"{API}/sessions/current", headers=h).json()["match"]
            assert m["status"] == "declined"
            assert "decline_reason" not in m  # il motivo non arriva alla persona
            assert requests.get(f"{API}/psy/requests/{sid}", headers=ph).status_code == 404
            assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": pid}, headers=h).status_code == 409
            r = requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": others[0]}, headers=h)
            assert r.status_code == 200 and r.json()["match"]["status"] == "pending" and pid in r.json()["match"]["tried_ids"]
            r = requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": others[-1]}, headers=h)
            assert r.status_code == 409  # la nuova richiesta è in attesa
        finally:
            pause(ph)

    def test_expired_after_48_hours(self):
        ph, pid = verified_psy()
        try:
            h, sid, others = story_to(pid)
            past = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.expires_at": past}})
            assert requests.get(f"{API}/sessions/current", headers=h).json()["match"]["status"] == "expired"
            assert requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph).status_code == 404
            assert all(x["id"] != sid for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"])
            # cambiando le preferenze si ricalcola senza chi non ha risposto
            r = requests.put(f"{API}/sessions/{sid}/choices", json=CHOICES, headers=h)
            assert r.status_code == 200 and r.json()["match"] is None
            m = requests.post(f"{API}/sessions/{sid}/match", headers=h).json()["match"]
            assert pid not in [p["psychologist"]["id"] for p in m["proposals"]] and pid in m["tried_ids"]
        finally:
            pause(ph)

    def test_priority_first(self):
        ph, pid = verified_psy()
        try:
            _, normal, _ = story_to(pid)
            _, urgent, _ = story_to(pid, parts=("Mi sento confuso su chi sono.", "A volte penso di farla finita."), exclude=None)
            lst = requests.get(f"{API}/psy/requests", headers=ph).json()["requests"]
            ids = [x["id"] for x in lst]
            assert ids.index(urgent) < ids.index(normal)
            d = requests.get(f"{API}/psy/requests/{urgent}", headers=ph).json()
            assert d["priority"] is True and d["risk"]["keywords"] == ["suicidio"] and d["analysis"]["risk_level"] == "alto"
        finally:
            pause(ph)
