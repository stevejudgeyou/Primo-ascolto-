# Consenso informato dello psicologo compilato dall'app: dati dello studio, firma, PDF, conferma al colloquio
import requests
from bson import ObjectId

from conftest import API
from test_chat import IDENTITY, accepted_pair, db
from test_psy import PASSWORD
from test_push import assert_generic, new_token, pushes
from test_requests import pause, verified_psy
from test_retention import ago, run_sweep
from test_story_api import new_person

STUDIO = {
    "address": "Via Saragozza 10, 40123 Bologna",
    "phone": "051 123456",
    "pec": "dott.verdi@pec.it",
    "vat_number": "01234567890",
    "services": "sostegno psicologico e psicoterapia",
    "tools": "colloquio clinico",
    "session_minutes": 50,
    "frequency": "settimanale",
    "fee_note": "esente IVA, comprensivo di ENPAP 2%",
    "payment_methods": "bonifico o carta",
    "online_platform": "Google Meet",
    "insurance_company": "Assicurazioni Esempio",
    "insurance_policy": "POL-998877",
}
SIG = {"paths": ["M10,10 L60,40 L90,20", "M20,50 l0.5,0.5"], "width": 300, "height": 120}


def signed_pair():
    ph, h, sid = shared_pair()
    requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
    cc = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).json()
    r = requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json={"text_sha256": cc["text_sha256"], "signature": SIG}, headers=h)
    assert r.status_code == 200, r.text
    return ph, h, sid


def documents(ph):
    r = requests.get(f"{API}/psy/documents", headers=ph)
    assert r.status_code == 200, r.text
    return r.json()["documents"]


def shared_pair():
    """Psicologo con richiesta accettata, persona che ha condiviso i dati con il primo messaggio."""
    ph, h, sid = accepted_pair()
    requests.put(f"{API}/persons/me/identity", json=IDENTITY, headers=h)
    assert requests.post(f"{API}/sessions/{sid}/chat", json={"text": "Buongiorno", "share_identity": True}, headers=h).status_code == 200
    return ph, h, sid


class TestStudio:
    def test_defaults_and_save(self):
        ph, _ = verified_psy()
        try:
            r = requests.get(f"{API}/psy/me/studio", headers=ph).json()
            assert r["complete"] is False and r["studio"]["tools"] == "colloquio clinico"
            r = requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            assert r.status_code == 200 and r.json()["complete"] is True
            assert requests.get(f"{API}/psy/me/studio", headers=ph).json()["studio"]["insurance_policy"] == "POL-998877"
        finally:
            pause(ph)

    def test_validation(self):
        ph, _ = verified_psy()
        try:
            for bad in ({"phone": "abc"}, {"pec": "no"}, {"vat_number": "123"}, {"session_minutes": 5}, {"insurance_policy": ""}):
                assert requests.put(f"{API}/psy/me/studio", json={**STUDIO, **bad}, headers=ph).status_code in (400, 422), bad
        finally:
            pause(ph)


class TestFlow:
    def test_needs_studio_and_shared_identity(self):
        ph, h, sid = accepted_pair()
        try:
            assert requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).status_code == 409  # niente studio
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            r = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph)
            assert r.status_code == 409 and "condiviso" in r.json()["detail"]
            assert requests.get(f"{API}/sessions/{sid}/clinical-consent", headers=h).json()["status"] == "none"
        finally:
            pause(ph)

    def test_fill_sign_pdf_discuss(self):
        ph, h, sid = shared_pair()
        try:
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            r = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph)
            assert r.status_code == 200, r.text
            cc = r.json()
            assert cc["status"] == "to_sign"
            # compilato da solo con i dati di entrambi
            for piece in ("Luna Rossi", "RSSLNU80A41A944B", "POL-998877", "Via Saragozza 10", "50 minuti", "Google Meet"):
                assert piece in cc["text"], piece
            raw = db.sessions.find_one({"clinical_consent.text_sha256": cc["text_sha256"]})
            assert "Rossi" not in str(raw["clinical_consent"])  # testo cifrato nel database

            # la persona lo vede e firma; serve la versione giusta del testo
            p = requests.get(f"{API}/sessions/{sid}/clinical-consent", headers=h).json()
            assert p["text"] == cc["text"]
            assert requests.post(f"{API}/psy/requests/{sid}/clinical-consent/discussed", headers=ph).status_code == 409
            assert requests.post(f"{API}/sessions/{sid}/clinical-consent/pdf-link", headers=h).status_code == 409
            bad = requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json={"text_sha256": "0" * 64, "signature": SIG}, headers=h)
            assert bad.status_code == 409
            empty = {"paths": [], "width": 300, "height": 120}
            assert requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json={"text_sha256": cc["text_sha256"], "signature": empty}, headers=h).status_code == 400
            r = requests.post(
                f"{API}/sessions/{sid}/clinical-consent/sign",
                json={"text_sha256": cc["text_sha256"], "signature": SIG, "sts_opposition": True},
                headers=h,
            )
            assert r.status_code == 200 and r.json()["status"] == "signed" and r.json()["sts_opposition"] is True
            assert requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json={"text_sha256": cc["text_sha256"], "signature": SIG}, headers=h).status_code == 409
            # firmato: non si può più rifare
            assert requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).status_code == 409

            # PDF per entrambi, tramite un link che vale pochi minuti
            for path, headers in ((f"/sessions/{sid}", h), (f"/psy/requests/{sid}", ph)):
                link = requests.post(f"{API}{path}/clinical-consent/pdf-link", headers=headers).json()["path"]
                pdf = requests.get(f"{API}{link}")
                assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf" and pdf.content[:4] == b"%PDF"
            assert requests.get(f"{API}/clinical-consent/pdf/non-valido").status_code == 404

            r = requests.post(f"{API}/psy/requests/{sid}/clinical-consent/discussed", headers=ph)
            assert r.status_code == 200 and r.json()["status"] == "discussed"
            assert requests.get(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).json()["status"] == "discussed"
        finally:
            pause(ph)

    def test_typed_signature(self):
        """Firma scritta con la tastiera: vale solo il proprio nome e cognome, che nel database resta cifrato."""
        ph, h, sid = shared_pair()
        try:
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph)
            cc = requests.get(f"{API}/sessions/{sid}/clinical-consent", headers=h).json()
            assert cc["signer_name"] == "Luna Rossi"

            def sign(name):
                body = {"text_sha256": cc["text_sha256"], "signature": {"typed_name": name}}
                return requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json=body, headers=h)

            assert sign(" ").status_code == 400 and sign("Luna").status_code == 400
            assert sign("luna  ROSSI").json()["status"] == "signed"
            raw = db.sessions.find_one({"clinical_consent.text_sha256": cc["text_sha256"]})
            assert raw["clinical_consent"]["signature"] == {"typed": True} and "Rossi" not in str(raw["clinical_consent"])
            link = requests.post(f"{API}/sessions/{sid}/clinical-consent/pdf-link", headers=h).json()["path"]
            pdf = requests.get(f"{API}{link}")
            assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
        finally:
            pause(ph)

    def test_refill_before_signing(self):
        ph, h, sid = shared_pair()
        try:
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            first = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).json()
            requests.put(f"{API}/psy/me/studio", json={**STUDIO, "insurance_policy": "POL-NUOVA"}, headers=ph)
            second = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).json()
            assert "POL-NUOVA" in second["text"] and second["text_sha256"] != first["text_sha256"]
            # chi firma la versione vecchia viene fermato
            r = requests.post(f"{API}/sessions/{sid}/clinical-consent/sign", json={"text_sha256": first["text_sha256"], "signature": SIG}, headers=h)
            assert r.status_code == 409
        finally:
            pause(ph)

    def test_others_cannot_read(self):
        ph, h, sid = shared_pair()
        try:
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph)
            assert requests.get(f"{API}/sessions/{sid}/clinical-consent", headers=new_person("TEST_Other")).status_code == 404
            other, _ = verified_psy()
            pause(other)
            assert requests.get(f"{API}/psy/requests/{sid}/clinical-consent", headers=other).status_code == 404
        finally:
            pause(ph)

    def test_unsigned_deleted_with_person_account(self):
        ph, h, sid = shared_pair()
        try:
            requests.put(f"{API}/psy/me/studio", json=STUDIO, headers=ph)
            cc = requests.post(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).json()
            assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
            assert db.sessions.find_one({"clinical_consent.text_sha256": cc["text_sha256"]}) is None
            assert documents(ph) == []  # non firmato: non resta niente
        finally:
            pause(ph)


class TestLeftToThePsychologist:
    """La persona va via: il consenso firmato resta da scaricare per 30 giorni (handover.py)."""

    def test_change_keeps_only_the_signed_consent(self):
        ph, h, sid = signed_pair()
        token = new_token()
        try:
            requests.put(f"{API}/psy/me/push-token", json={"token": token}, headers=ph)
            assert documents(ph) == []  # finché la persona c'è, si scarica dalla chat
            db.sessions.update_one({"_id": ObjectId(sid)}, {"$set": {"match.responded_at": ago(3)}})
            db.messages.update_many({"session_id": sid}, {"$set": {"created_at": ago(3)}})
            r = requests.post(f"{API}/sessions/{sid}/match/change", headers=h)
            assert r.status_code == 200, r.text
            assert "clinical_consent" not in db.sessions.find_one({"_id": ObjectId(sid)})
            assert db.messages.count_documents({"session_id": sid}) == 0
            assert requests.get(f"{API}/psy/requests/{sid}/clinical-consent", headers=ph).status_code == 404
            (d,) = documents(ph)
            assert d["signer_name"] == "Luna Rossi" and d["downloaded_at"] is None
            raw = db.consent_handover.find_one({"_id": ObjectId(d["id"])})
            assert "Rossi" not in str(raw) and sid not in str(raw)  # cifrato e senza legami con il racconto
            got = pushes(token, 1)
            assert [x["notice"] for x in got] == ["psy_document"]
            assert_generic(got)

            link = requests.post(f"{API}/psy/documents/{d['id']}/pdf-link", headers=ph).json()["path"]
            pdf = requests.get(f"{API}{link}")
            assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
            assert documents(ph)[0]["downloaded_at"]
        finally:
            pause(ph)

    def test_person_deletes_account(self):
        ph, h, sid = signed_pair()
        other, _ = verified_psy()
        try:
            assert requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h).status_code == 200
            assert db.sessions.find_one({"_id": ObjectId(sid)}) is None
            (d,) = documents(ph)
            # nessun altro può vederlo
            assert documents(other) == []
            assert requests.post(f"{API}/psy/documents/{d['id']}/pdf-link", headers=other).status_code == 404
            assert requests.get(f"{API}/psy/documents").status_code == 401
            link = requests.post(f"{API}/psy/documents/{d['id']}/pdf-link", headers=ph).json()["path"]
            run_sweep()
            assert len(documents(ph)) == 1
            db.consent_handover.update_one({"_id": ObjectId(d["id"])}, {"$set": {"delete_at": ago(1)}})
            run_sweep()
            assert documents(ph) == [] and requests.get(f"{API}{link}").status_code == 404
        finally:
            pause(ph)
            pause(other)

    def test_deleted_with_the_psychologist(self):
        ph, h, sid = signed_pair()
        requests.post(f"{API}/persons/me/delete", json={"confirm": True}, headers=h)
        (d,) = documents(ph)
        assert requests.post(f"{API}/psy/me/delete", json={"password": PASSWORD}, headers=ph).status_code == 200
        assert db.consent_handover.find_one({"_id": ObjectId(d["id"])}) is None
