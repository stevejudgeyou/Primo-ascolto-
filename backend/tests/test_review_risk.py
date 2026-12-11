# Controllo del pericolo sul testo originale + Step 4 "Rileggi"
import requests

from conftest import API
from risk import detect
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


class TestRiskOnStory:
    def test_text_part_flags_risk(self):
        h = new_person("TEST_Risk")
        sid, out = text_story(h, ["Sto male da mesi.", "Ogni tanto penso di farla finita."], finish=False)
        assert out[0]["risk"] is False and out[1]["risk"] is True
        assert requests.get(f"{API}/sessions/current", headers=h).json()["risk"] == {"detected": True}
        r = requests.post(f"{API}/sessions/{sid}/emergency", json={"choice": "continue", "at_s": 10}, headers=h)
        assert r.status_code == 200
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
