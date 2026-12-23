# Controllo del pericolo sul testo originale + Step 4 "Rileggi"
import time

import pytest
import requests

from analysis import Analysis, AnalysisResult
from conftest import API
from datacrypt import is_sealed
from risk import detect
from risk_phrases import DANGER, SAFE
from story import Session, emergency_due, is_priority, session_public
from test_story_api import AUDIO_BYTES, new_person
from test_transcription import wait_transcript


def text_story(h, parts, finish=True):
    sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
    out = [requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": t, "start_s": i * 10}, headers=h).json()
           for i, t in enumerate(parts)]
    if finish:
        assert requests.post(f"{API}/sessions/{sid}/finish", headers=h).status_code == 200
    return sid, out


class TestRiskDetect:
    def test_keywords(self):
        assert detect("A volte penso di farla finita.") == ["suicidio"]
        assert detect("Ho pensato al SUICIDIO") == ["suicidio"]
        assert detect("mi taglio le braccia") == ["autolesionismo"]
        assert detect("Mio marito mi picchia") == ["violenza"]
        assert detect("Non voglio più vivere così") == ["suicidio"]

    def test_no_false_alarm_on_normal_text(self):
        assert detect("Dormo male e al lavoro sono stanco, vorrei capire perché.") == []
        assert detect("Ho finito il turno e sono tornata a casa") == []


    @pytest.mark.parametrize("category,phrase", [(c, p) for c, ps in DANGER.items() for p in ps])
    def test_danger_phrases(self, category, phrase):
        assert detect(phrase)

    @pytest.mark.parametrize("phrase", SAFE)
    def test_safe_phrases(self, phrase):
        assert detect(phrase) == []

    def test_long_text_is_fast(self):
        t0 = time.monotonic()
        detect("non mi sento bene e vorrei che " * 70)
        assert time.monotonic() - t0 < 0.5


class TestEmergencyDue:
    """Il rischio notato solo dall'IA deve mostrare i numeri alla persona, senza dirle che cosa ha notato."""

    def story(self, level, events=()):
        return Session(person_id="p", mode="text", created_at="2026-12-22T10:00:00+00:00", emergency_events=list(events),
                       analysis=Analysis(status="done", provider="fake", requested_at="2026-12-22T10:00:00+00:00",
                                         result=AnalysisResult(risk_level=level, model_risk_level=level)))

    def test_ai_only_risk(self):
        assert emergency_due(self.story("nessuno")) is False
        for level in ("da verificare", "alto"):
            s = self.story(level)
            assert emergency_due(s) is True
            public = session_public(s)
            assert public["risk"] == {"detected": False, "emergency_due": True, "question_due": False}
            assert "risk_level" not in str(public)

    def test_shown_once(self):
        seen = {"choice": "continue", "at_s": 0, "at": "2026-12-22T10:05:00+00:00", "moment": "analysis"}
        assert emergency_due(self.story("alto", [seen])) is False


class TestRiskOnStory:
    def test_review_edit_checked(self):
        h = new_person("TEST_RiskEdit")
        sid, _ = text_story(h, ["Dormo male.", "Penso di farla finita."])
        requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 10}, headers=h)
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        url = f"{API}/sessions/{sid}/review/parts"
        # correggere un refuso in una frase già segnalata non riapre la schermata
        assert requests.patch(f"{url}/1", json={"text": "Penso a volte di farla finita."}, headers=h).json()["risk"] is False
        assert requests.patch(f"{url}/0", json={"text": "Dormo bene."}, headers=h).json()["risk"] is False
        assert requests.patch(f"{url}/0", json={"text": "Voglio morire."}, headers=h).json()["risk"] is True
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"]["emergency_due"] is True
        r = requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 0, "moment": "review"}, headers=h)
        assert r.status_code == 200
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"]["emergency_due"] is False

    def test_text_part_flags_risk(self):
        h = new_person("TEST_Risk")
        sid, out = text_story(h, ["Sto male da mesi.", "Ogni tanto penso di farla finita."], finish=False)
        assert out[0]["risk"] is False and out[1]["risk"] is True
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"] == {"detected": True, "emergency_due": True, "question_due": False}
        r = requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 10}, headers=h)
        assert r.status_code == 200
        # schermata chiusa: non torna, finché non arriva un'altra frase di pericolo
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"] == {"detected": True, "emergency_due": False, "question_due": False}
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "Non voglio vivere.", "start_s": 30}, headers=h)
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"]["emergency_due"] is True
        assert requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "boh", "at_s": 10}, headers=h).status_code == 422

    def test_removed_risky_part_stays_flagged(self):
        h = new_person("TEST_RiskRemoved")
        sid, _ = text_story(h, ["Sto male.", "Mi faccio del male quando sono sola."])
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        r = requests.patch(f"{API}/sessions/{sid}/review/parts/1", json={"excluded": True}, headers=h)
        assert r.status_code == 200 and r.json()["excluded"] is True
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"]["detected"] is True

    def test_audio_transcript_checked(self):
        h = new_person("TEST_RiskAudio")
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                      data={"duration_s": "20"}, headers=h)
        wait_transcript(h)
        # la trascrizione finta non contiene parole di pericolo
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"]["detected"] is False


class TestSafetyQuestion:
    """La domanda per tutti dopo il racconto: "Sì" e "Preferisco non rispondere" mostrano i numeri."""

    def risk(self, h):
        return requests.get(f"{API}/sessions/current", headers=h).json()["risk"]

    @pytest.mark.parametrize("answer,numbers", [("no", False), ("yes", True), ("skip", True)])
    def test_answers(self, answer, numbers):
        h = new_person("TEST_Safety")
        sid, _ = text_story(h, ["Ho già salutato tutti."], finish=False)
        url = f"{API}/sessions/{sid}/safety"
        assert self.risk(h)["question_due"] is False
        assert requests.post(url, json={"answer": answer}, headers=h).status_code == 409  # racconto ancora aperto
        requests.post(f"{API}/sessions/{sid}/finish", headers=h)
        assert self.risk(h) == {"detected": False, "emergency_due": False, "question_due": True}
        assert requests.post(url, json={"answer": "forse"}, headers=h).status_code == 422
        r = requests.post(url, json={"answer": answer}, headers=h).json()
        assert r["risk"] == {"detected": False, "emergency_due": numbers, "question_due": False}
        # vale la prima risposta
        assert requests.post(url, json={"answer": "no"}, headers=h).json()["risk"]["emergency_due"] is numbers
        requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 0, "moment": "question"}, headers=h)
        assert self.risk(h)["emergency_due"] is False

    def test_numbers_already_seen_come_back_after_yes(self):
        h = new_person("TEST_SafetyAgain")
        sid, _ = text_story(h, ["Voglio morire."])
        requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 0}, headers=h)
        requests.post(f"{API}/sessions/{sid}/safety", json={"answer": "yes"}, headers=h)
        assert self.risk(h)["emergency_due"] is True

    def test_only_yes_gives_priority(self):
        def story(answer):
            return Session(person_id="p", mode="text", status="recorded", created_at="2026-12-23T10:00:00+00:00",
                           safety={"answer": answer, "at": "2026-12-23T10:05:00+00:00"})
        assert [is_priority(story(a)) for a in ("yes", "skip", "no")] == [True, False, False]
        # nel database la risposta è cifrata
        assert is_sealed(story("yes").to_mongo()["safety"]["answer"])
        assert Session.from_mongo({**story("yes").to_mongo(), "_id": "x"}).safety.answer == "yes"

    def test_other_person_404(self):
        h1, h2 = new_person("TEST_SafetyA"), new_person("TEST_SafetyB")
        sid, _ = text_story(h1, ["Mia."])
        assert requests.post(f"{API}/sessions/{sid}/safety", json={"answer": "no"}, headers=h2).status_code == 404


class TestReview:
    def test_full_review_flow(self):
        h = new_person("TEST_Review")
        sid, _ = text_story(h, ["Prima parte origniale.", "Seconda parte.", "Terza parte."])
        r = requests.post(f"{API}/sessions/{sid}/review", headers=h)
        assert r.status_code == 200
        parts = r.json()["review"]["parts"]
        assert [p["idx"] for p in parts] == [0, 1, 2] and parts[0]["original"] == parts[0]["text"]
        # idempotente
        assert requests.post(f"{API}/sessions/{sid}/review", headers=h).json()["review"]["parts"] == parts
        # correzione di una parola: l'originale resta
        r = requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"text": "  Prima parte   originale. "}, headers=h)
        assert r.status_code == 200 and r.json()["text"] == "Prima parte originale." and r.json()["original"] == "Prima parte origniale."
        # testo vuoto non ammesso
        assert requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"text": "   "}, headers=h).status_code == 400
        assert requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={}, headers=h).status_code == 400
        assert requests.patch(f"{API}/sessions/{sid}/review/parts/9", json={"excluded": True}, headers=h).status_code == 404
        # togli e rimetti
        for flag in (True, False, True):
            assert requests.patch(f"{API}/sessions/{sid}/review/parts/2", json={"excluded": flag}, headers=h).json()["excluded"] is flag
        c = requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h)
        assert c.status_code == 200 and c.json()["review"]["confirmed_at"]
        # dopo la conferma non si cambia più
        assert requests.patch(f"{API}/sessions/{sid}/review/parts/1", json={"excluded": True}, headers=h).status_code == 409
        assert requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h).status_code == 409

    def test_cannot_exclude_everything(self):
        h = new_person("TEST_ReviewAll")
        sid, _ = text_story(h, ["Una parte sola."])
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"excluded": True}, headers=h)
        assert requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h).status_code == 400

    def test_not_ready(self):
        h = new_person("TEST_ReviewDraft")
        sid, _ = text_story(h, ["Bozza."], finish=False)
        assert requests.post(f"{API}/sessions/{sid}/review", headers=h).status_code == 409
        assert requests.patch(f"{API}/sessions/{sid}/review/parts/0", json={"excluded": True}, headers=h).status_code == 409

    def test_audio_review_uses_transcript(self):
        h = new_person("TEST_ReviewAudio")
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                      data={"duration_s": "20"}, headers=h)
        t = wait_transcript(h)
        r = requests.post(f"{API}/sessions/{sid}/review", headers=h).json()["review"]["parts"]
        assert [p["original"] for p in r] == [p["text"] for p in t["parts"]]

    def test_other_person_404(self):
        h1, h2 = new_person("TEST_A"), new_person("TEST_B")
        sid, _ = text_story(h1, ["Mia."])
        assert requests.post(f"{API}/sessions/{sid}/review", headers=h2).status_code == 404
        assert requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "stop", "at_s": 1}, headers=h2).status_code == 404
