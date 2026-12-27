# Prenotare il primo incontro (booking.py)
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest
import requests
from bson import ObjectId

import admin_psy
from booking import label, soon
from conftest import API
from datacrypt import seal_obj, unseal_obj
from test_change_psychologist import FREE, ago, change, do_change, move_messages, psy_email, write
from test_chat import IDENTITY, accepted_pair, db
from test_psy import PASSWORD
from test_push import assert_generic, new_token, pushes
from test_reminders import run
from reminders import remind_meetings
from story import Session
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
        assert row["booking"] == {"status": "booked", "label": d["label"], "mode": "online", "by": "person", "soon": None, "previous_label": None}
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
        assert change(h, sid)["reason"] == "no_reply"
        propose(ph, sid)
        assert change(h, sid) == FREE
        act(h, sid, "ask")
        assert change(h, sid) == FREE
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.updated_at": ago(49), "booking.psy_active_at": ago(60)}})
        move_messages(sid, "person", 70)
        assert change(h, sid)["reason"] == "no_reply"
        assert do_change(h, sid).status_code == 200
        assert "booking" not in db.sessions.find_one({"_id": ObjectId(sid)})  # si cancella con la chat

    def test_no_wait_with_a_meeting_booked(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        write(h, sid, "Grazie, a presto")
        move_messages(sid, "person", 50)
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.psy_active_at": ago(60)}})
        assert change(h, sid) == FREE
        set_start(sid, ago(3))  # dopo l'incontro il vecchio messaggio non conta più
        assert change(h, sid) == FREE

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
        pick(h, sid)
        write(h, sid, "Un messaggio privato")
        assert change(h, sid) == FREE
        assert act(h, sid, "cancel").json()["free_to_change"] is True
        assert change(h, sid) == {"reason": "cancelled", "from": None}
        # la home non parla di "aggiornamento": l'ha fatto lei
        assert requests.get(f"{API}/persons/me", headers=h).json()["request"]["can_change"] is False
        m = do_change(h, sid).json()["match"]
        assert m["status"] == "ended" and m["ended_by"] == "person"
        raw = db.sessions.find_one({"_id": ObjectId(sid)})
        assert "booking" not in raw and db.messages.count_documents({"session_id": sid}) == 0
        assert requests.get(f"{API}/psy/requests/{sid}/booking", headers=ph).status_code in (404, 409)

    def test_change_with_a_meeting_booked_or_past(self, pair):
        ph, h, sid = pair
        t = new_token()
        propose(ph, sid)
        pick(h, sid)
        requests.put(f"{API}/psy/me/push-token", json={"token": t}, headers=ph)
        assert do_change(h, sid).status_code == 200
        assert "booking" not in db.sessions.find_one({"_id": ObjectId(sid)})
        assert [d["notice"] for d in pushes(t, 1)] == ["psy_booking_gone"]

        ph2, h2, sid2 = accepted_pair()
        try:
            propose(ph2, sid2)
            pick(h2, sid2)
            set_start(sid2, ago(3))
            assert change(h2, sid2) == FREE and do_change(h2, sid2).status_code == 200
        finally:
            pause(ph2)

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
        assert pick(h, sid).json()["free_to_change"] is False and change(h, sid) == FREE

    def test_asking_other_times_means_staying(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        act(h, sid, "cancel")
        act(h, sid, "ask")
        assert change(h, sid) == FREE

    def test_psychologist_cancels(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        # ritirare degli orari mai scelti non è una disdetta
        requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert change(h, sid) == FREE
        propose(ph, sid, rev=psy(ph, sid)["rev"])
        pick(h, sid)
        requests.post(f"{API}/psy/requests/{sid}/booking/cancel", json={"rev": psy(ph, sid)["rev"]}, headers=ph)
        assert change(h, sid)["reason"] == "cancelled"


def at_rome(days, hour, minute=0):
    """Tra "days" giorni, all'ora italiana indicata, in UTC."""
    d = (datetime.now(ROME) + timedelta(days=days)).replace(hour=hour, minute=minute, second=0, microsecond=0)
    return d.astimezone(timezone.utc)


def booked_long_ago(sid, start):
    set_start(sid, start.isoformat())
    db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.updated_at": ago(24 * 10)}})


class TestReminder:
    """Il promemoria prima dell'incontro: in app, nel calendario, sul telefono."""

    def test_home_and_list_say_when(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        home = lambda: requests.get(f"{API}/persons/me", headers=h).json()["request"]["booking"]["soon"]
        assert home() is None  # tra 3 giorni
        set_start(sid, at_rome(1, 15, 30).isoformat())
        assert home() == "domani alle 15:30" and person(h, sid)["soon"] == "domani alle 15:30"
        row = next(x for x in requests.get(f"{API}/psy/requests", headers=ph).json()["requests"] if x["id"] == sid)
        assert row["booking"]["soon"] == "domani alle 15:30"
        set_start(sid, at_rome(2, 0, 5).isoformat())
        assert home() is None
        set_start(sid, ago(0.2))
        assert home() is None
        set_start(sid, at_rome(1, 9).isoformat())
        act(h, sid, "cancel")
        assert home() is None

    def test_today(self, pair, monkeypatch):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        set_start(sid, at_rome(3, 18).isoformat())
        monkeypatch.setattr("booking.now", lambda: at_rome(3, 8))
        assert soon(Session.from_mongo(db.sessions.find_one({"_id": ObjectId(sid)})).booking) == "oggi alle 18:00"

    def test_calendar_says_nothing_about_who(self, pair):
        ph, h, sid = pair
        propose(ph, sid, online_info="https://meet.example/abc")
        assert requests.post(f"{API}/sessions/{sid}/booking/calendar-link", headers=h).status_code == 409
        pick(h, sid)
        files = []
        for path, hh in ((f"/sessions/{sid}", h), (f"/psy/requests/{sid}", ph)):
            link = requests.post(f"{API}{path}/booking/calendar-link", headers=hh).json()["path"]
            r = requests.get(f"{API}{link}")
            assert r.status_code == 200 and r.headers["content-type"].startswith("text/calendar")
            files.append(r.text)
        ics = files[0]
        assert files[0] == files[1] and "SUMMARY:Appuntamento\r\n" in ics and ics.count("BEGIN:VALARM") == 2
        start = person(h, sid)["label"]
        utc = datetime.strptime(ics.split("DTSTART:")[1].split("\r\n")[0], "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
        assert label(utc.isoformat()) == start
        for word in ("meet.example", "Luna", "sicolog", "scolta", sid):
            assert word not in ics
        assert requests.get(f"{API}/booking/calendar/finto").status_code == 404
        act(h, sid, "cancel")
        assert requests.get(f"{API}{link}").status_code == 404  # disdetto: il vecchio link non vale più

    def test_calendar_only_for_the_two_of_them(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        other, _ = verified_psy()
        try:
            assert requests.post(f"{API}/psy/requests/{sid}/booking/calendar-link", headers=other).status_code == 404
            assert requests.post(f"{API}/sessions/{sid}/booking/calendar-link", headers=ph).status_code in (401, 403)
        finally:
            pause(other)

    def test_one_generic_notice_the_day_before(self, pair):
        ph, h, sid = pair
        tp, th = new_token(), new_token()
        propose(ph, sid)
        pick(h, sid)
        requests.put(f"{API}/psy/me/push-token", json={"token": tp}, headers=ph)
        requests.put(f"{API}/persons/me/push-token", json={"token": th}, headers=h)
        sent = lambda t: [d["notice"] for d in db.fake_push.find({"tokens": t}) if d["notice"].endswith("soon")]
        start = at_rome(3, 15, 30)
        booked_long_ago(sid, start)
        run(start - timedelta(hours=25), remind_meetings)
        run((start - timedelta(hours=24)).replace(hour=1), remind_meetings)  # di notte no
        assert sent(th) == []
        for _ in range(3):
            run(start - timedelta(hours=23), remind_meetings)
        assert sent(th) == ["person_meeting_soon"] and sent(tp) == ["psy_meeting_soon"]
        assert_generic(list(db.fake_push.find({"tokens": {"$in": [tp, th]}})))
        # spostato: è un incontro nuovo, quindi un promemoria nuovo
        propose(ph, sid, slot(9, "11:00"), rev=psy(ph, sid)["rev"])
        run(start - timedelta(hours=23), remind_meetings)
        pick(h, sid)
        start = at_rome(9, 11)
        booked_long_ago(sid, start)
        run(start - timedelta(hours=20), remind_meetings)
        assert len(sent(th)) == 2
        act(h, sid, "cancel")
        run(start - timedelta(hours=2), remind_meetings)
        assert len(sent(th)) == 2

    def test_no_notice_when_just_booked(self, pair):
        ph, h, sid = pair
        propose(ph, sid)
        pick(h, sid)
        th = new_token()
        requests.put(f"{API}/persons/me/push-token", json={"token": th}, headers=h)
        start = at_rome(3, 15)
        set_start(sid, start.isoformat())
        db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"booking.updated_at": (start - timedelta(hours=5)).isoformat()}})
        run(start - timedelta(hours=4), remind_meetings)
        assert db.fake_push.count_documents({"tokens": th}) == 0
