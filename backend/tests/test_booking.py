# Prenotare il primo incontro (booking.py)
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
import requests
from bson import ObjectId

import admin_psy
from booking import label
from conftest import API
from datacrypt import seal_obj, unseal_obj
from test_change_psychologist import ago, change, do_change, move_messages, psy_email, write
from test_chat import IDENTITY, accepted_pair, db
from test_psy import PASSWORD
from test_push import assert_generic, new_token, pushes
from test_requests import pause, story_to, verified_psy

ROME = ZoneInfo("Europe/Rome")


def slot(days=3, time="15:30", mode="online"):
    return {"day": (datetime.now(ROME) + timedelta(days=days)).date().isoformat(), "time": time, "mode": mode}


def propose(ph, sid, *slots, rev=None, **kw):
    body = {"slots": list(slots) or [slot(), slot(4, "10:00")], "minutes": 50, "fee_eur": 0, "rev": rev, **kw}
    return requests.post(f"{API}/psy/requests/{sid}/booking", json=body, headers=ph)


def person(h, sid):
    r = requests.get(f"{API}/sessions/{sid}/booking", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def psy(ph, sid):
    r = requests.get(f"{API}/psy/requests/{sid}/booking", headers=ph)
    assert r.status_code == 200, r.text
    return r.json()


def act(h, sid, action, **body):
    return requests.post(f"{API}/sessions/{sid}/booking/{action}", json={"rev": person(h, sid)["rev"], **body}, headers=h)


def pick(h, sid, i=0, **body):
    requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
    return act(h, sid, "choose", slot_id=person(h, sid)["slots"][i]["id"], share_identity=True, **body)


def set_start(sid, start):
    """Sposta nel tempo l'incontro fissato."""
    raw = db.sessions.find_one({"_id": ObjectId(sid)})["booking"]["data"]
    db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.data": seal_obj({**unseal_obj(raw), "start": start})}})


@pytest.fixture
def pair():
    ph, h, sid = accepted_pair()
    yield ph, h, sid
    pause(ph)


class TestFlow:
    def test_propose_choose_and_both_see_it(self, pair):
        ph, h, sid = pair
        assert person(h, sid)["status"] == "none"
        r = propose(ph, sid, slot(4, "10:00"), slot(3, "15:30"), online_info="  Link:  https://meet.example/abc ")
        assert r.status_code == 200, r.text
        p = person(h, sid)
        assert p["status"] == "proposed" and p["fee_eur"] == 0 and p["minutes"] == 50
        assert p["online_info"] == "Link: https://meet.example/abc"
        assert [x["label"][-9:] for x in p["slots"]] == ["ore 15:30", "ore 10:00"]  # in ordine di data, ora italiana
        # senza dati condivisi non si fissa: niente servizi in anonimato
        assert act(h, sid, "choose", slot_id=p["slots"][0]["id"]).status_code == 409
        assert act(h, sid, "choose", slot_id=p["slots"][0]["id"], share_identity=True).status_code == 409
        assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).json()["identity"] is None
        r = pick(h, sid)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "booked" and r.json()["identity_shared"] is True
        d = psy(ph, sid)
        assert d["status"] == "booked" and d["label"] == p["slots"][0]["label"] and d["by"] == "person"
        assert requests.get(f"{API}/psy/requests/{sid}/chat", headers=ph).json()["identity"]["first_name"] == "Luna"
        row = next(x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid)
        assert row["booking"] == {"status": "booked", "label": d["label"], "mode": "online", "by": "person", "previous_label": None}
        assert requests.get(f"{API}/persons/me", headers=h).json()["request"]["booking"]["status"] == "booked"

    def test_person_moves_asks_and_cancels(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        first = pick(h, sid).json()["label"]
        r = pick(h, sid)  # l'altro orario
        assert r.json()["previous_label"] == first and r.json()["label"] != first
        second = r.json()["label"]
        r = act(h, sid, "ask")
        assert r.json()["status"] == "asked" and r.json()["label"] is None and r.json()["previous_label"] == second
        assert psy(ph, sid)["status"] == "asked"
        assert propose(ph, sid, slot(5), rev=psy(ph, sid)["rev"]).status_code == 200
        pick(h, sid)
        r = act(h, sid, "cancel")
        assert r.json()["status"] == "cancelled" and r.json()["by"] == "person" and r.json()["previous_label"]
        assert act(h, sid, "cancel").status_code == 409
        assert act(h, sid, "ask").json()["status"] == "asked"  # ci ripensa

    def test_psychologist_moves_and_cancels(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        old = pick(h, sid).json()["label"]
        r = propose(ph, sid, slot(6), rev=psy(ph, sid)["rev"])
        assert r.status_code == 200
        p = person(h, sid)
        assert p["status"] == "proposed" and p["label"] is None and p["previous_label"] == old  # quello di prima non vale più
        pick(h, sid)
        r = requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert r.json()["status"] == "cancelled" and person(h, sid)["by"] == "psy" and person(h, sid)["slots"] == []

    def test_old_screen_cannot_confirm_something_changed(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        p = person(h, sid)
        requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
        propose(ph, sid, slot(7), rev=p["rev"])
        body = {"slot_id": p["slots"][0]["id"], "rev": p["rev"], "share_identity": True}
        assert requests.post(f"{API}/sessions/{sid}/booking/choose", json=body, headers=h).status_code == 409
        assert propose(ph, sid, slot(8), rev=p["rev"]).status_code == 409
        assert requests.post(f"{API}/sessions/{sid}/booking/ask", json={"rev": p["rev"]}, headers=h).status_code == 409

    def test_after_the_meeting(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        set_start(sid, ago(0.5))  # è in corso
        assert person(h, sid)["status"] == "booked" and person(h, sid)["can_change"] is False
        assert act(h, sid, "cancel").status_code == 409
        set_start(sid, ago(3))
        assert person(h, sid)["status"] == "past" and act(h, sid, "ask").status_code == 409
        assert propose(ph, sid, slot(9), rev=psy(ph, sid)["rev"]).status_code == 200


class TestRules:
    def test_bad_proposals(self, pair):
        ph, h, sid = pair
        for bad in (
            [slot(-1)], [slot(61)], [slot(3, "05:00")], [slot(3, "23:00")], [slot(3, "15:00"), slot(3, "15:30")],
            [slot(mode="di persona")],  # il suo profilo dice solo online
        ):
            r = propose(ph, sid, *bad)
            assert r.status_code == 400, (bad, r.text)
        assert propose(ph, sid, *[slot(i) for i in range(1, 8)]).status_code == 422
        assert propose(ph, sid, slot(3, "25:00")).status_code == 422
        assert propose(ph, sid, fee_eur=10).status_code == 400  # più della tariffa vista dalla persona
        assert person(h, sid)["status"] == "none"

    def test_in_person_needs_an_address(self, pair):
        ph, h, sid = pair
        requests.patch(f"{API}/psy/me", json={"modes": ["online", "di persona"], "city": "Catania"}, headers=ph)
        assert propose(ph, sid, slot(mode="di persona")).status_code == 400
        assert propose(ph, sid, slot(mode="di persona"), place="Via Etnea 1, Catania").status_code == 200
        assert person(h, sid)["place"] == "Via Etnea 1, Catania"

    def test_only_accepted_and_only_the_two_of_them(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        ph2, h2, sid2 = accepted_pair()
        try:
            assert requests.get(f"{API}/sessions/{sid}/booking", headers=h2).status_code == 404
            assert requests.get(f"{API}/psy/requests/{sid}/booking", headers=ph2).status_code == 404
            assert propose(ph2, sid).status_code == 404
            assert requests.post(f"{API}/sessions/{sid}/booking/cancel", json={"rev": "x"}, headers=h2).status_code == 404
            for url in (f"/sessions/{sid}/booking", f"/psy/requests/{sid}/booking"):
                assert requests.get(API + url).status_code == 401
        finally:
            pause(ph2)
        ph3, pid3 = verified_psy()
        try:
            _, sid3, _ = story_to(pid3)
            assert propose(ph3, sid3).status_code == 409  # non ha ancora accettato
        finally:
            pause(ph3)

    def test_same_hour_goes_to_one_person_only(self):
        ph, pid = verified_psy()
        try:
            people = []
            for _ in range(2):
                h, sid, _ = story_to(pid)
                requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
                assert propose(ph, sid, slot(3, "15:30"), slot(4, "10:00")).status_code == 200
                requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
                people.append((h, sid, person(h, sid)))

            def go(x):
                h, sid, p = x
                body = {"slot_id": p["slots"][0]["id"], "rev": p["rev"], "share_identity": True}
                return requests.post(f"{API}/sessions/{sid}/booking/choose", json=body, headers=h).status_code

            with ThreadPoolExecutor(2) as ex:
                codes = list(ex.map(go, people))
            assert sorted(codes) == [200, 409]
            h, sid, _ = people[codes.index(409)]
            p = person(h, sid)
            assert [x["label"][-5:] for x in p["slots"]] == ["10:00"]  # l'ora presa è sparita
            assert propose(ph, sid, slot(3, "16:00"), rev=p["rev"]).status_code == 409  # si sovrappone
            assert "booking_lock" not in db.psychologists.find_one({"_id": ObjectId(pid)})
        finally:
            pause(ph)

    def test_summer_time_label(self):
        assert label("2025-07-15T13:30:00+00:00") == "martedì 15 luglio 2025, ore 15:30"
        assert label("2025-01-15T13:30:00+00:00") == "mercoledì 15 gennaio 2025, ore 14:30"


class TestPrivacy:
    def test_sealed_in_the_database_and_generic_notices(self, pair):
        ph, h, sid = pair
        tp, th = new_token(), new_token()
        requests.put(f"{API}/psy/me/push-token", json={"token": tp}, headers=ph)
        requests.put(f"{API}/persons/me/push-token", json={"token": th}, headers=h)
        propose(ph, sid, online_info="Stanza segreta")
        pick(h, sid)
        raw = json.dumps(db.sessions.find_one({"_id": ObjectId(sid)})["booking"])
        assert "segreta" not in raw and '"start"' not in raw and "fee" not in raw
        got = pushes(th, 1)
        assert [d["notice"] for d in got] == ["person_update"]
        assert_generic(got)
        got = pushes(tp, 1)
        assert [d["notice"] for d in got] == ["psy_booking_update"]
        assert_generic(got)

    def test_deleting_the_account_frees_the_psychologist(self, pair):
        ph, h, sid = pair
        tp = new_token()
        requests.put(f"{API}/psy/me/push-token", json={"token": tp}, headers=ph)
        propose(ph, sid)
        pick(h, sid)
        pushes(tp, 1)
        assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
        assert db.sessions.find_one({"_id": ObjectId(sid)}) is None
        assert [d["notice"] for d in pushes(tp, 2)][-1] == "psy_booking_gone"

    def test_psychologist_leaves(self, pair):
        ph, h, sid = pair
        th = new_token()
        propose(ph, sid)
        pick(h, sid)
        requests.put(f"{API}/persons/me/push-token", json={"token": th}, headers=h)
        r = requests.post(f"{API}/psy/me/delete", json={"password": PASSWORD}, headers=ph)
        assert r.status_code == 200, r.text
        assert "booking" not in db.sessions.find_one({"_id": ObjectId(sid)})
        assert len(pushes(th, 1)) == 1


class TestWaiting:
    """Proporre un incontro vale come rispondere (story.change_option)."""

    def test_proposal_is_a_reply_and_asking_is_a_question(self, pair):
        ph, h, sid = pair
        write(h, sid)
        move_messages(sid, "person", 49)
        assert change(h, sid)["allowed"] is True
        propose(ph, sid)
        assert change(h, sid) is None
        act(h, sid, "ask")
        assert change(h, sid)["allowed"] is False
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.updated_at": ago(49), "booking.psy_active_at": ago(60)}})
        move_messages(sid, "person", 70)
        assert change(h, sid)["allowed"] is True
        assert do_change(h, sid).status_code == 200
        assert "booking" not in db.sessions.find_one({"_id": ObjectId(sid)})  # si cancella con la chat

    def test_no_wait_with_a_meeting_booked(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        write(h, sid, "Grazie, a presto")
        move_messages(sid, "person", 50)
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.psy_active_at": ago(60)}})
        assert change(h, sid) is None
        set_start(sid, ago(3))  # dopo l'incontro il vecchio messaggio non conta più
        assert change(h, sid) is None

    def test_revoked_psychologist(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pid = db.sessions.find_one({"_id": ObjectId(sid)})["match"]["chosen_id"]
        requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
        admin_psy.main(["x", "revoca", psy_email(pid)])
        assert person(h, sid)["psychologist_available"] is False
        assert pick(h, sid).status_code == 409
        assert change(h, sid)["reason"] == "unavailable"


class TestChangeAfterCancelling:
    """Chi disdice non deve aspettare 48 ore per scegliere un altro psicologo."""

    def test_person_cancels_and_changes_at_once(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        assert do_change(h, sid).status_code == 409
        pick(h, sid)
        write(h, sid, "Un messaggio privato")
        assert change(h, sid) is None and do_change(h, sid).status_code == 409  # prima si disdice
        assert act(h, sid, "cancel").json()["free_to_change"] is True
        assert change(h, sid) == {"allowed": True, "reason": "cancelled", "from": None}
        # la home non parla di "aggiornamento": l'ha fatto lei
        assert requests.get(f"{API}/persons/me", headers=h).json()["request"]["can_change"] is False
        m = do_change(h, sid).json()["match"]
        assert m["status"] == "ended" and m["ended_by"] == "person"
        raw = db.sessions.find_one({"_id": ObjectId(sid)})
        assert "booking" not in raw and db.messages.count_documents({"session_id": sid}) == 0
        assert requests.get(f"{API}/psy/requests/{sid}/booking", headers=ph).status_code in (404, 409)

    def test_new_proposal_does_not_take_the_choice_away(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        act(h, sid, "cancel")
        propose(ph, sid, slot(6), rev=psy(ph, sid)["rev"])
        assert change(h, sid)["reason"] == "cancelled"
        requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert change(h, sid)["reason"] == "cancelled"
        propose(ph, sid, slot(6), rev=psy(ph, sid)["rev"])
        assert pick(h, sid).json()["free_to_change"] is False and change(h, sid) is None

    def test_asking_other_times_means_staying(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        act(h, sid, "cancel")
        act(h, sid, "ask")
        assert change(h, sid)["reason"] == "no_reply" and do_change(h, sid).status_code == 409

    def test_psychologist_cancels(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        # ritirare degli orari mai scelti non è una disdetta
        requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert change(h, sid) is None
        propose(ph, sid, rev=psy(ph, sid)["rev"])
        pick(h, sid)
        requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert change(h, sid)["reason"] == "cancelled"
