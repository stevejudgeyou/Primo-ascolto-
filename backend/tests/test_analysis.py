# Step 5: analisi IA (con ANALYSIS_PROVIDER=fake nel server di test) + verifica delle citazioni
import time

import requests

from analysis import build_user_message, quote_found, response_text, verify
from conftest import API
from test_review_risk import text_story
from test_story_api import new_person

PARTS = [
    {"idx": 0, "start_s": 0, "text": "Dormo male da mesi, mi sveglio alle quattro."},
    {"idx": 2, "start_s": 75, "text": "Preferirei incontri online, abito a Bologna."},
]


def raw(**over):
    base = {
        "sintesi": [{"frase": "Dorme male da mesi.", "parte": 0, "citazione": "Dormo male da mesi"}],
        "temi": [{"tema": "sonno", "parte": 0, "citazione": "dormo male"}],
        "preferenze": {"modalita": {"valore": "online", "parte": 2, "citazione": "incontri online"},
                       "citta": {"valore": "Bologna", "parte": 2, "citazione": "abito a Bologna"},
                       "budget_massimo_euro": None, "sullo_psicologo": []},
        "rischio": {"livello": "nessuno", "note": []},
        "domande_da_esplorare": [{"domanda": "Cosa è cambiato mesi fa?", "parte": 0, "citazione": "da mesi"}],
    }
    base.update(over)
    return base


class TestResponseText:
    """Risposte di Mistral: stringa semplice oppure lista con "thinking" + "text" (modelli che ragionano)."""

    def test_plain_string(self):
        assert response_text(' {"a": 1} ') == '{"a": 1}'

    def test_reasoning_chunks_keep_only_text(self):
        content = [
            {"type": "thinking", "thinking": [{"type": "text", "text": "La persona dice... {non JSON}"}]},
            {"type": "text", "text": '{"sintesi": '},
            {"type": "text", "text": "[]}"},
        ]
        assert response_text(content) == '{"sintesi": []}'

    def test_code_fence_removed(self):
        assert response_text('```json\n{"a": 1}\n```') == '{"a": 1}'

    def test_unknown_content_rejected(self):
        import pytest

        with pytest.raises(TypeError):
            response_text(None)


class TestVerify:
    def test_quote_matching_ignores_case_accents_punctuation(self):
        assert quote_found("DORMO male, da mesi!", PARTS[0]["text"])
        assert quote_found("mi sveglio alle quattro", PARTS[0]["text"])
        assert not quote_found("dormo bene", PARTS[0]["text"])
        assert not quote_found("", PARTS[0]["text"])
        assert not quote_found("orm", PARTS[0]["text"])  # solo parole intere

    def test_valid_output(self):
        r = verify(raw(), PARTS, keyword_risk=False)
        assert r.summary[0].found and r.summary[0].start_s == 0
        assert [t.text for t in r.themes] == ["sonno"]
        assert r.preferences.mode.text == "online" and r.preferences.city.text == "Bologna"
        assert r.risk_level == "nessuno" and r.citations_not_found == 0

    def test_citation_not_found_kept_but_flagged(self):
        r = verify(raw(sintesi=[{"frase": "Ha paura del buio.", "parte": 0, "citazione": "ho paura del buio"},
                                {"frase": "Citazione nella parte sbagliata.", "parte": 2, "citazione": "dormo male"}]),
                   PARTS, keyword_risk=False)
        assert len(r.summary) == 2 and not any(c.found for c in r.summary)
        assert r.citations_not_found == 2

    def test_unknown_theme_and_mode_dropped(self):
        r = verify(raw(temi=[{"tema": "depressione maggiore", "parte": 0, "citazione": "dormo male"}],
                       preferenze={"modalita": {"valore": "telepatia", "parte": 2, "citazione": "online"}}),
                   PARTS, keyword_risk=False)
        assert r.themes == [] and r.preferences.mode is None

    def test_risk_can_only_go_up(self):
        assert verify(raw(), PARTS, keyword_risk=True).risk_level == "alto"
        r = verify(raw(rischio={"livello": "da verificare",
                                "note": [{"frase": "Nota senza citazione valida", "parte": 0, "citazione": "xyz"}]}),
                   PARTS, keyword_risk=False)
        assert r.risk_level == "da verificare" and len(r.risk_notes) == 1  # mai nascosta
        assert verify(raw(rischio={"livello": "boh"}), PARTS, keyword_risk=False).risk_level == "da verificare"

    def test_garbage_does_not_crash(self):
        for g in (None, [], "testo", {"sintesi": "non una lista", "temi": [1, 2], "rischio": 5}):
            r = verify(g, PARTS, keyword_risk=False)
            assert r.summary == [] and r.risk_level == "nessuno"

    def test_prompt_message_has_no_personal_data_and_marks_parts(self):
        m = build_user_message(PARTS)
        assert "[parte 2 · minuto 01:15]" in m and "Bologna" in m


def wait_analysis(h, timeout=10):
    end = time.time() + timeout
    while time.time() < end:
        a = requests.get(f"{API}/sessions/current", headers=h).json()["analysis"]
        if a and a["status"] != "pending":
            return a
        time.sleep(0.2)
    raise AssertionError("analisi ancora in corso")


class TestAnalysisFlow:
    def test_confirm_starts_analysis_only_on_kept_parts(self):
        h = new_person("TEST_Analysis")
        sid, _ = text_story(h, ["Dormo male da mesi e sono stanco.", "Questa parte la tolgo io."])
        requests.post(f"{API}/sessions/{sid}/review", headers=h)
        requests.patch(f"{API}/sessions/{sid}/review/parts/1", json={"excluded": True}, headers=h)
        assert requests.post(f"{API}/sessions/{sid}/analyze", headers=h).status_code == 409  # non confermato
        c = requests.post(f"{API}/sessions/{sid}/review/confirm", headers=h).json()
        assert c["analysis"]["status"] in ("pending", "done")
        a = wait_analysis(h)
        assert a["status"] == "done" and a["themes"] == ["sonno"]
        # alla persona non arrivano sintesi né rischio
        assert set(a) == {"status", "themes", "preferences"}
        assert requests.post(f"{API}/sessions/{sid}/analyze", headers=h).status_code == 409  # già fatta
