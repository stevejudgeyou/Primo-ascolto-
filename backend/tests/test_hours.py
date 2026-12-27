# Gli orari della settimana nell'abbinamento
import pytest
import requests
from pydantic import ValidationError

import admin_psy
import test_requests
from conftest import API
from hours import Band, compare, in_common, label, merged
from matching import DEMO_PSYCHOLOGISTS, rank
from test_choices import OK, confirmed_story
from test_matching import C, P
from test_psy import auth, register
from test_requests import CHOICES, story_to
from test_story_api import new_person


def B(day, start, end):
    return Band(day=day, start=start, end=end)


TUE = B(1, "12:00", "13:00")  # l'esempio di Stefano: il martedì dalle 12 alle 13


class TestCompare:
    def test_needs_a_full_hour_on_the_same_day(self):
        assert in_common([TUE], [B(1, "09:00", "18:00")]) == [TUE]
        assert in_common([TUE], [TUE]) == [TUE]
        assert not in_common([TUE], [B(1, "12:30", "18:00")])  # solo mezz'ora
        assert not in_common([TUE], [B(2, "12:00", "13:00")])

    def test_order_and_words(self):
        cmp = lambda *free: compare([TUE], list(free), "donna")  # noqa: E731
        assert cmp(B(1, "09:00", "18:00")) == (0, "È libera quando puoi tu: martedì dalle 12 alle 13.")
        assert compare([TUE], [TUE], "uomo")[1].startswith("È libero ")
        near = cmp(B(4, "12:00", "13:00"), B(1, "15:00", "19:30"))
        assert near == (1, "Non ha posto quando puoi tu. L'orario più vicino: martedì dalle 15 alle 19:30.")
        assert cmp() == (2, "Non ha ancora indicato i suoi orari liberi.")
        assert cmp(B(4, "12:00", "13:00"), B(2, "18:00", "20:00")) == (
            3, "Non ha posto quando puoi tu. L'orario più vicino: mercoledì dalle 18 alle 20.")

    def test_sunday_is_next_to_monday(self):
        assert "domenica" in compare([B(0, "09:00", "10:00")], [B(6, "09:00", "10:00"), B(2, "09:00", "10:00")], "donna")[1]

    def test_many_in_common_are_cut_short(self):
        free = [B(d, "09:00", "13:00") for d in range(4)]
        assert compare(free, free, "donna")[1] == "È libera quando puoi tu: lunedì dalle 9 alle 13, martedì dalle 9 alle 13 e in altri momenti."

    def test_merged(self):
        assert merged([B(1, "13:00", "14:00"), B(0, "09:00", "10:00"), TUE]) == [B(0, "09:00", "10:00"), B(1, "12:00", "14:00")]
        assert merged([B(1, "09:00", "18:00"), TUE]) == [B(1, "09:00", "18:00")]
        assert label(B(6, "09:30", "11:00")) == "domenica dalle 9:30 alle 11"

    def test_bad_bands(self):
        for bad in [(7, "09:00", "10:00"), (1, "12:00", "12:30"), (1, "13:00", "12:00"), (1, "12:15", "14:00"), (1, "9:00", "10:00")]:
            with pytest.raises(ValidationError):
                B(*bad)


class TestRankHours:
    def ids(self, c, ps):
        return [pr.psychologist_id for pr in rank(c, ps)]

    def test_who_is_free_comes_first_even_with_fewer_themes(self):
        ps = [P("ignoto", themes=["sonno", "famiglia"]), P("altro-giorno", themes=["sonno", "famiglia"], hours=[B(3, "12:00", "13:00")]),
              P("libera", fee_eur=90, hours=[B(1, "09:00", "14:00")])]
        c = dict(themes=["sonno", "famiglia"])
        assert self.ids(C(hours=[TUE], **c), ps) == ["libera", "ignoto", "altro-giorno"]
        assert self.ids(C(**c), ps)[-1] == "libera"  # chi non indica orari: tutto come prima
        assert all(pr.hours_rank is None for pr in rank(C(**c), ps))

    def test_nobody_free_is_never_an_empty_page(self):
        ps = [P("venerdi", hours=[B(4, "12:00", "13:00")]), P("stesso-giorno", hours=[B(1, "15:00", "19:00")])]
        out = rank(C(hours=[TUE]), ps)
        assert [pr.psychologist_id for pr in out] == ["stesso-giorno", "venerdi"] and [pr.hours_rank for pr in out] == [1, 3]

    def test_city_before_hours_before_gender_except_for_violence(self):
        base = dict(themes=["sonno", "violenza subita"], modes=["di persona"])
        ps = [P("qui", gender="uomo", city="Bologna", **base), P("lontana-libera", city="Torino", hours=[TUE], **base)]
        assert self.ids(C(mode="di persona", city="Bologna", hours=[TUE]), ps)[0] == "qui"
        ps = [P("libero", gender="uomo", hours=[TUE], **base), P("psicologa", gender="donna", **base)]
        assert self.ids(C(gender="donna", hours=[TUE]), ps)[0] == "libero"
        assert self.ids(C(gender="donna", hours=[TUE], themes=["sonno", "violenza subita"]), ps)[0] == "psicologa"

    def test_demo_profiles_have_valid_hours(self):
        for d in DEMO_PSYCHOLOGISTS:
            assert d["hours"] and [Band(**b) for b in d["hours"]]


class TestApi:
    def test_person_saves_hours_and_sees_them_in_the_match(self):
        h = new_person("TEST_Hours")
        sid = confirmed_story(h)
        put = lambda hours: requests.put(f"{API}/sessions/{sid}/choices", json={**OK, "hours": hours}, headers=h)  # noqa: E731
        assert put([{"day": 1, "start": "13:00", "end": "12:00"}]).status_code == 422
        assert put([TUE.model_dump()] * 22).status_code == 422
        r = put([{"day": 1, "start": "13:00", "end": "14:00"}, TUE.model_dump()])
        assert r.status_code == 200 and r.json()["choices"]["hours"] == [{"day": 1, "start": "12:00", "end": "14:00"}]
        # nel database sono cifrati, come i temi
        raw = str(test_requests.db.sessions.find_one({"choices.confirmed_at": r.json()["choices"]["confirmed_at"]})["choices"])
        assert "12:00" not in raw
        r = requests.post(f"{API}/sessions/{sid}/match", headers=h)
        assert r.status_code == 200, r.text
        assert all(p["hours_rank"] in (0, 1, 2, 3) for p in r.json()["match"]["proposals"])
        assert put([]).json()["choices"]["hours"] == []  # si può togliere

    def test_psychologist_sets_hours_and_reads_the_persons(self):
        r, _ = register(hours=[TUE.model_dump()])
        assert r.status_code == 201, r.text
        ph = auth(r.json()["token"])
        me = lambda body: requests.patch(f"{API}/psy/me", json=body, headers=ph)  # noqa: E731
        assert r.json()["psychologist"]["hours"] == [TUE.model_dump()]
        assert me({"bio": "Ciao"}).json()["hours"] == [TUE.model_dump()]  # le altre modifiche non li toccano
        new = [{"day": 2, "start": "09:00", "end": "12:30"}]
        assert me({"hours": new}).json()["hours"] == new
        assert me({"hours": [{"day": 2, "start": "09:00", "end": "09:30"}]}).status_code == 422
        assert me({"hours": []}).json()["hours"] == []

    def test_chosen_psychologist_reads_when_the_person_can(self, monkeypatch):
        r, email = register(themes=[test_requests.THEME], hours=[TUE.model_dump()])
        ph, pid = auth(r.json()["token"]), r.json()["psychologist"]["id"]
        admin_psy.main(["x", "approva", email])
        monkeypatch.setattr(test_requests, "CHOICES", {**CHOICES, "hours": [TUE.model_dump()]})
        h, sid, _ = story_to(pid)
        proposal = next(p for p in requests.get(f"{API}/sessions/current", headers=h).json()["match"]["proposals"]
                        if p["psychologist"]["id"] == pid)
        assert proposal["hours_rank"] == 0 and "hours" not in proposal["psychologist"]
        assert requests.get(f"{API}/psy/requests/{sid}", headers=ph).json()["hours"] == ["martedì dalle 12 alle 13"]
        requests.post(f"{API}/psy/requests/{sid}/accept", headers=ph)
        assert requests.get(f"{API}/psy/requests/{sid}/booking", headers=ph).json()["wanted_hours"] == ["martedì dalle 12 alle 13"]
