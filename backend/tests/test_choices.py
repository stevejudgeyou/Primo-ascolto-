# Step 6: conferma di temi e preferenze
import requests

from conftest import API
from test_analysis import wait_analysis
from test_review_risk import text_story
from test_story_api import new_person

OK = {"themes": ["sonno", "stress da lavoro o studio"], "mode": "di persona", "city": " Bologna ", "max_budget_eur": 60,
      "gender": "donna"}


def confirmed_story(h):
    sid, _ = text_story(h, ["Dormo male da mesi."])
    requests.post(f"{API}/sessions/{sid}/review", headers=h)
    requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
    wait_analysis(h)
    return sid


class TestChoices:
    def test_theme_list(self):
        d = requests.get(f"{API}/themes").json()
        assert "sonno" in d["themes"] and d["modes"] == ["online", "di persona", "indifferente"]
        # ogni tema sta in un gruppo, e in uno solo
        assert sorted(t for g in d["groups"] for t in g["themes"]) == sorted(d["themes"])

    def test_save_and_read(self):
        h = new_person("TEST_Choices")
        sid = confirmed_story(h)
        r = requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h)
        assert r.status_code == 200, r.text
        c = r.json()["choices"]
        assert c["themes"] == OK["themes"] and c["city"] == "Bologna" and c["gender"] == "donna" and c["confirmed_at"]
        assert requests.get(f"{API}/sessions/current", headers=h).json()["choices"]["max_budget_eur"] == 60
        # si può cambiare idea: online toglie la città, budget "non so"
        r = requests.put(f"{API}/sessions/{sid}/choices",
                         json={"themes": ["sonno"], "mode": "online", "city": "Bologna", "max_budget_eur": None}, headers=h)
        c = r.json()["choices"]
        assert c["city"] is None and c["max_budget_eur"] is None and c["gender"] == "indifferente"

    def test_resume_step(self):
        """"Riprendi da dove eri" porta al punto giusto, non sempre all'inizio della rilettura."""
        h = new_person("TEST_Resume")
        step = lambda: requests.get(f"{API}/persons/me", headers=h).json()["step"]
        assert step() is None
        requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h)
        assert step() == "record"
        requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h)
        assert step() == "write"
        sid, _ = text_story(h, ["Dormo male da mesi."])
        assert step() == "sent"
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        assert step() == "review"
        requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
        wait_analysis(h)
        assert step() == "choices"
        requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h)
        assert step() == "match"

    def test_validation(self):
        h = new_person("TEST_ChoicesBad")
        sid = confirmed_story(h)
        put = lambda body: requests.put(f"{API}/sessions/{sid}/choices", json={**OK, **body}, headers=h).status_code
        assert put({"themes": []}) == 422
        assert put({"themes": ["sonno"] * 6}) == 422
        assert put({"themes": ["depressione"]}) == 400
        assert put({"mode": "telepatia"}) == 422
        assert put({"city": "   "}) == 400  # di persona senza città
        assert put({"max_budget_eur": -5}) == 422
        assert put({"gender": "altro"}) == 422
        assert put({"themes": ["Sonno", "sonno"]}) == 200

    def test_needs_confirmed_review(self):
        h = new_person("TEST_ChoicesEarly")
        sid, _ = text_story(h, ["Una parte."])
        assert requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h).status_code == 409

    def test_other_person_404(self):
        h1, h2 = new_person("TEST_A"), new_person("TEST_B")
        sid = confirmed_story(h1)
        assert requests.put(f"{API}/sessions/{sid}/choices", json=OK, headers=h2).status_code == 404
