# Step 3: trascrizione in parti brevi (con TRANSCRIBE_PROVIDER=fake nel server di test)
import time

import requests

from conftest import API
from test_story_api import AUDIO_BYTES, new_person
from transcription import Segment, split_into_parts


def wait_transcript(h, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        t = requests.get(f"{API}/sessions/current", headers=h).json()["transcript"]
        if t and t["status"] != "pending":
            return t
        time.sleep(0.2)
    raise AssertionError("trascrizione ancora in corso")


class TestTranscriptionFlow:
    def test_audio_upload_starts_transcription(self):
        h = new_person("TEST_Transcribe")
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h).json()["id"]
        r = requests.post(f"{API}/sessions/{sid}/audio", files={"file": ("r.webm", AUDIO_BYTES, "audio/webm")},
                          data={"duration_s": "30"}, headers=h)
        assert r.status_code == 200, r.text
        assert r.json()["transcript"]["status"] in ("pending", "done")
        t = wait_transcript(h)
        assert t["status"] == "done"
        parts = t["parts"]
        assert parts and [p["idx"] for p in parts] == list(range(len(parts)))
        starts = [p["start_s"] for p in parts]
        assert starts == sorted(starts) and starts[0] == 0
        assert all(p["text"].strip() for p in parts)
        # già fatta: non si rilancia
        assert requests.post(f"{API}/sessions/{sid}/transcribe", headers=h).status_code == 409

    def test_text_session_not_transcribed(self):
        h = new_person("TEST_TextNoTranscribe")
        sid = requests.post(f"{API}/sessions", json={"mode": "text"}, headers=h).json()["id"]
        requests.post(f"{API}/sessions/{sid}/text-parts", json={"text": "ciao", "start_s": 0}, headers=h)
        assert requests.post(f"{API}/sessions/{sid}/transcribe", headers=h).status_code == 409
        requests.post(f"{API}/sessions/{sid}/finish", headers=h)
        assert requests.post(f"{API}/sessions/{sid}/transcribe", headers=h).status_code == 409
        assert requests.get(f"{API}/sessions/current", headers=h).json()["transcript"] is None

    def test_other_person_cannot_retry(self):
        h1, h2 = new_person("TEST_A"), new_person("TEST_B")
        sid = requests.post(f"{API}/sessions", json={"mode": "audio"}, headers=h1).json()["id"]
        assert requests.post(f"{API}/sessions/{sid}/transcribe", headers=h2).status_code == 404


class TestSplitIntoParts:
    def test_long_segment_split_by_sentences_with_times(self):
        text = "Prima frase qui. Seconda frase lì. Terza frase ancora. Quarta e ultima frase."
        parts = split_into_parts([Segment(start=10, end=30, text=text)])
        assert len(parts) == 2
        assert parts[0].start_s == 10 and parts[0].text == "Prima frase qui. Seconda frase lì."
        assert 10 < parts[1].start_s < 30 and parts[1].end_s == 30

    def test_short_pieces_merged(self):
        parts = split_into_parts([Segment(start=0, end=1, text=" Sì."), Segment(start=1, end=5, text=" Va avanti da mesi ormai.")])
        assert len(parts) == 1 and parts[0].text == "Sì. Va avanti da mesi ormai." and parts[0].start_s == 0

    def test_empty_segments_dropped(self):
        assert split_into_parts([Segment(start=0, end=1, text="   ")]) == []
