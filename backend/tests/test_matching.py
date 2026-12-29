# Step 7: punteggio e scelta dello psicologo
import requests

from conftest import API
from matching import DEMO_PSYCHOLOGISTS, Psychologist, rank, score
from story import ChoicesIn
from test_choices import OK, confirmed_story
from test_story_api import new_person

DEMO = [Psychologist.from_mongo(d) for d in DEMO_PSYCHOLOGISTS]


def P(id, **kw):
    base = dict(id=id, name=id, gender="donna", themes=["sonno"], modes=["online"], city=None, fee_eur=50, albo_verified=True)
    return Psychologist(**{**base, **kw})


def C(**kw):
    base = dict(themes=["sonno"], mode="indifferente")
    return ChoicesIn(**{**base, **kw})


class TestScore:
    def test_prd_points(self):
        c = ChoicesIn(**OK)
        giulia = next(p for p in DEMO if p.id == "demo-01")
        pr = score(c, giulia)
        assert pr.score == 3 * 2 + 1 + 1 + 1 and pr.shared_themes == ["sonno", "stress da lavoro o studio"]
        assert any("Bologna" in r for r in pr.reasons)

    def test_mode_missing_minus_two_and_budget_over_minus_one(self):
        pr = score(C(mode="di persona", city="Bologna", max_budget_eur=40), P("x", modes=["online"], fee_eur=50))
        assert pr.score == 3 - 2 - 1

    def test_other_city_no_city_point(self):
        pr = score(C(mode="di persona", city="bologna"), P("x", modes=["di persona"], city="Milano"))
        assert pr.score == 3 + 1 and "Milano" in pr.reasons[-1]

    def test_indifferent_and_unknown_budget_neutral(self):
        assert score(C(), P("x", fee_eur=900)).score == 3

    def test_demo_ranking(self):
        ids = [pr.psychologist_id for pr in rank(ChoicesIn(**OK), DEMO)]
        assert ids == ["demo-01", "demo-04", "demo-09"]

    def test_demo_catania(self):
        """La prova parte da Catania: chi la cerca lì deve trovare qualcuno, con i temi del racconto finto."""
        first = rank(C(mode="di persona", city="catania"), DEMO)[0]
        assert first.psychologist_id == "demo-09" and "Riceve di persona a Catania." in first.reasons


class TestRank:
    def test_only_shared_theme_verified_active(self):
        ps = [P("a", themes=["famiglia"]), P("b", albo_verified=False), P("c", active=False), P("d")]
        assert [pr.psychologist_id for pr in rank(C(), ps)] == ["d"]

    def test_tie_more_shared_themes_wins(self):
        ps = [P("a", themes=["sonno"], modes=["online"]), P("b", themes=["sonno", "famiglia"], modes=["di persona"])]
        c = C(themes=["sonno", "famiglia"], mode="online")  # a: 3+1=4, b: 6-2=4
        assert [pr.psychologist_id for pr in rank(c, ps)] == ["b", "a"]

    def test_gender_preference_before_price_and_score(self):
        ps = [P("a", fee_eur=70, gender="donna"), P("b", fee_eur=50, gender="uomo", themes=["sonno", "famiglia"]),
              P("c", fee_eur=50, gender="donna")]
        c = dict(themes=["sonno", "famiglia"], max_budget_eur=60)
        assert [pr.psychologist_id for pr in rank(C(gender="donna", **c), ps)] == ["c", "a", "b"]
        assert [pr.psychologist_id for pr in rank(C(gender="uomo", **c), ps)] == ["b", "c", "a"]
        assert [pr.psychologist_id for pr in rank(C(**c), ps)] == ["b", "c", "a"]  # indifferente: decide il punteggio

    def test_gender_preference_explained(self):
        reasons = lambda g, p: score(C(gender=g), P("x", gender=p)).reasons[-1]  # noqa: E731
        assert reasons("donna", "donna") == "È una psicologa, come preferivi."
        assert reasons("donna", "uomo") == "È uno psicologo: avevi indicato una psicologa."
        assert "preferivi" not in reasons("indifferente", "uomo") and "indicato" not in reasons("indifferente", "uomo")

    def test_city_before_gender_except_for_violence(self):
        base = dict(themes=["sonno", "violenza subita"], modes=["online", "di persona"])
        ps = [P("vicino", gender="uomo", city="Bologna", **base), P("lontana", gender="donna", city="Torino", **base)]
        c = dict(mode="di persona", city="Bologna", gender="donna")
        assert rank(C(themes=["sonno"], **c), ps)[0].psychologist_id == "vicino"
        assert rank(C(themes=["sonno", "violenza subita"], **c), ps)[0].psychologist_id == "lontana"

    def test_same_city_first_when_in_person(self):
        ps = [P("torino", themes=["sonno", "famiglia"], modes=["online", "di persona"], city="Torino", fee_eur=40),
              P("bologna", modes=["di persona"], city="Bologna", fee_eur=90),
              P("solo-online", themes=["sonno", "famiglia"], city="Bologna")]
        c = C(themes=["sonno", "famiglia"], mode="di persona", city=" bologna ", max_budget_eur=60)
        assert [pr.psychologist_id for pr in rank(c, ps)][0] == "bologna"
        # la città conta solo per chi vuole incontri di persona
        for mode in ("online", "indifferente"):
            assert rank(C(themes=["sonno", "famiglia"], mode=mode, city="Bologna"), ps)[0].psychologist_id != "bologna"

    def test_max_three(self):
        assert len(rank(C(), [P(str(i)) for i in range(6)])) == 3


class TestMatchApi:
    def test_flow(self):
        h = new_person("TEST_Match")
        sid = confirmed_story(h)
        assert requests.post(f"{API}/sessions/{sid}/match", headers=h).status_code == 409  # senza scelte
        requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h)
        r = requests.post(f"{API}/sessions/{sid}/match", headers=h)
        assert r.status_code == 200, r.text
        m = r.json()["match"]
        ids = [p["psychologist"]["id"] for p in m["proposals"]]
        assert ids == ["demo-01", "demo-04", "demo-09"] and m["chosen_id"] is None
        first = m["proposals"][0]
        assert first["psychologist"]["demo"] is True and first["reasons"] and "score" not in first
        requests.post(f"{API}/sessions/{sid}/safety", json={"answer": "no"}, headers=h)
        assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": "demo-05"}, headers=h).status_code == 400
        r = requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": "demo-04"}, headers=h)
        assert r.status_code == 200 and r.json()["match"]["chosen_id"] == "demo-04"
        # dopo la scelta: niente seconda scelta, niente nuove preferenze, la proposta non cambia
        assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": "demo-01"}, headers=h).status_code == 409
        assert requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h).status_code == 409
        again = requests.post(f"{API}/sessions/{sid}/match", headers=h).json()["match"]
        assert again["chosen_id"] == "demo-04" and [p["psychologist"]["id"] for p in again["proposals"]] == ids

    def test_new_choices_reset_proposal(self):
        h = new_person("TEST_Match2")
        sid = confirmed_story(h)
        requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h)
        requests.post(f"{API}/sessions/{sid}/match", headers=h)
        r = requests.put(f"{API}/sessions/{sid}/choices", json={**OK, "themes": ["famiglia"], "mode": "online"}, headers=h)
        assert r.json()["match"] is None
        m = requests.post(f"{API}/sessions/{sid}/match", headers=h).json()["match"]
        assert all("famiglia" in p["shared_themes"] for p in m["proposals"]) and m["proposals"]

    def test_other_person_cannot_choose(self):
        h = new_person("TEST_Match3")
        sid = confirmed_story(h)
        requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h)
        requests.post(f"{API}/sessions/{sid}/match", headers=h)
        other = new_person("TEST_Match4")
        assert requests.post(f"{API}/sessions/{sid}/match/choose", json={"psychologist_id": "demo-01"}, headers=other).status_code == 404
