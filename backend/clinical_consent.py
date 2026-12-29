"""Consenso informato dello psicologo, compilato dall'app (richiesta di Stefano del 15/12).

1. Lo psicologo inserisce una volta sola i dati dello studio (indirizzo, telefono, compenso, polizza...).
2. Dopo che la persona ha condiviso i suoi dati, lo psicologo tocca "Invia il consenso informato": l'app riempie
   il modello (clinical_consent_text.py) e salva una copia fissa, cifrata, del testo.
3. La persona lo legge, sceglie se opporsi all'invio al Sistema Tessera Sanitaria e firma con il dito
   (o scrivendo il suo nome, se non può disegnare).
   Entrambi possono scaricare il PDF con la firma.
4. Lo psicologo conferma di averne parlato al primo colloquio: il consenso deve seguire una spiegazione a voce.

Il modulo vive dentro il racconto (session.clinical_consent): si cancella con l'account della persona,
come la chat. Lo psicologo deve scaricare il PDF e conservarlo lui per 5 anni. Se la persona va via, una copia firmata
gli resta da scaricare per 30 giorni (handover.py).
"""
import hashlib
import json
import os
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Annotated, Optional
from zoneinfo import ZoneInfo

import jwt
from bson import ObjectId
from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from clinical_consent_text import CLINICAL_CONSENT_VERSION, render
from models import Person, Signature, same_name
from story import Session, request_status

ROME = ZoneInfo("Europe/Rome")
PDF_LINK_MINUTES = 5
VAT_RE = re.compile(r"^[0-9]{11}$")
PHONE_RE = re.compile(r"^\+?[0-9 ]{6,20}$")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

STUDIO_DEFAULTS = {
    "services": "consulenza e sostegno psicologico",
    "tools": "colloquio clinico",
    "session_minutes": 50,
    "frequency": "settimanale",
    "payment_methods": "bonifico bancario o carta di pagamento",
}
STUDIO_REQUIRED = ["address", "phone", "insurance_company", "insurance_policy", *STUDIO_DEFAULTS]


class StudioIn(BaseModel):
    address: str = Field(min_length=5, max_length=160)  # via, numero, CAP e città dello studio
    phone: str = Field(max_length=20)
    pec: Optional[str] = Field(default=None, max_length=120)
    vat_number: Optional[str] = Field(default=None, max_length=11)
    services: str = Field(min_length=3, max_length=160)
    tools: str = Field(min_length=3, max_length=200)
    session_minutes: int = Field(ge=15, le=240)
    frequency: str = Field(min_length=3, max_length=80)
    fee_note: Optional[str] = Field(default=None, max_length=200)  # es. "esente IVA, comprensivo di ENPAP 2%"
    payment_methods: str = Field(min_length=3, max_length=160)
    online_platform: Optional[str] = Field(default=None, max_length=80)
    insurance_company: str = Field(min_length=2, max_length=120)
    insurance_policy: str = Field(min_length=2, max_length=60)


class SignIn(BaseModel):
    text_sha256: str = Field(min_length=64, max_length=64)
    signature: Signature
    sts_opposition: bool = False


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def date_it(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone(ROME).strftime("%d/%m/%Y")


def datetime_it(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone(ROME).strftime("%d/%m/%Y alle %H:%M")


def clean_studio(d: StudioIn) -> dict:
    out = {k: (" ".join(v.split()) if isinstance(v, str) else v) for k, v in d.model_dump().items()}
    for k in ("pec", "vat_number", "fee_note", "online_platform"):
        out[k] = out.get(k) or None
    if not PHONE_RE.match(out["phone"]):
        raise HTTPException(400, "Telefono dello studio non valido")
    if out["pec"] and not EMAIL_RE.match(out["pec"]):
        raise HTTPException(400, "PEC non valida")
    if out["vat_number"] and not VAT_RE.match(out["vat_number"]):
        raise HTTPException(400, "Partita IVA non valida (11 cifre)")
    return out


def studio_complete(studio: Optional[dict]) -> bool:
    return bool(studio) and all(studio.get(k) for k in STUDIO_REQUIRED)


def status_of(cc: Optional[dict]) -> str:
    """none = non ancora inviato, to_sign = da firmare, signed = firmato, discussed = confermato al colloquio."""
    if not cc:
        return "none"
    if cc.get("discussed_at"):
        return "discussed"
    return "signed" if cc.get("signed_at") else "to_sign"


# ---------- PDF ----------
# DejaVu Sans (libero, vedi fonts/LICENSE): i caratteri di base dei PDF non hanno lettere come "Ș", "č" o "ł", e in un
# documento firmato il nome della persona deve essere scritto giusto
FONTS = Path(__file__).parent / "fonts"


def _strokes(path: str):
    """Legge le linee della firma ("M x,y L x,y ... l dx,dy") come liste di punti."""
    pts, out = [], []
    for cmd, x, y in re.findall(r"([MLml])\s*(-?[\d.]+)[ ,]+(-?[\d.]+)", path):
        x, y = float(x), float(y)
        if cmd in "ml" and pts:  # minuscolo = spostamento relativo
            x, y = pts[-1][0] + x, pts[-1][1] + y
        if cmd == "M" and pts:
            out.append(pts)
            pts = []
        pts.append((x, y))
    if pts:
        out.append(pts)
    return out


def build_pdf(text: str, cc: dict, typed_name: Optional[str] = None) -> bytes:
    from fpdf import FPDF

    pdf = FPDF(format="A4")
    pdf.add_font("DejaVu", "", FONTS / "DejaVuSans.ttf")
    pdf.add_font("DejaVu", "B", FONTS / "DejaVuSans-Bold.ttf")
    pdf.set_margins(20, 18, 20)
    pdf.set_auto_page_break(True, 18)
    pdf.add_page()
    width = pdf.w - pdf.l_margin - pdf.r_margin

    def write(h: float, txt: str) -> None:
        pdf.multi_cell(width, h, unicodedata.normalize("NFC", txt), align="L", new_x="LMARGIN", new_y="NEXT")

    title, *paragraphs = text.split("\n\n")
    pdf.set_font("DejaVu", "B", 15)
    write(7, title)
    pdf.ln(2)
    for p in paragraphs:
        head, *rest = p.split("\n")
        if rest:
            pdf.set_font("DejaVu", "B", 10.5)
            write(5.5, head)
            pdf.set_font("DejaVu", "", 10)
            write(5, "\n".join(rest))
        else:
            pdf.set_font("DejaVu", "", 10)
            write(5, head)
        pdf.ln(2.5)

    pdf.set_font("DejaVu", "B", 10.5)
    write(5.5, "Opposizione al Sistema Tessera Sanitaria")
    pdf.set_font("DejaVu", "", 10)
    write(5, "La persona " + ("SI OPPONE" if cc.get("sts_opposition") else "NON si oppone") + " all'invio dei dati delle fatture al Sistema Tessera Sanitaria.")
    pdf.ln(4)

    sig = cc.get("signature") or {}
    if pdf.get_y() > pdf.h - 70:
        pdf.add_page()
    pdf.set_font("DejaVu", "B", 10.5)
    write(5.5, "Firma della persona assistita")
    pdf.set_font("DejaVu", "", 9)
    write(
        4.5,
        f"Firmato nell'app AscoltaMente il {datetime_it(cc['signed_at'])} (ora italiana). "
        f"Versione del modulo {cc['version']}. Impronta del testo (SHA-256): {cc['text_sha256']}",
    )
    if typed_name:
        pdf.ln(2)
        pdf.set_font("DejaVu", "B", 12)
        write(7, typed_name)
        pdf.set_font("DejaVu", "", 9)
        write(4.5, "Firmato scrivendo il proprio nome con la tastiera, in alternativa alla firma disegnata.")
    box_w, box_h = 70.0, (0.0 if typed_name else 28.0)
    x0, y0 = pdf.l_margin, pdf.get_y() + 2
    sw, sh = float(sig.get("width") or 0), float(sig.get("height") or 0)
    if sw > 0 and sh > 0:
        scale = min(box_w / sw, box_h / sh)
        pdf.set_line_width(0.4)
        for path in sig.get("paths", []):
            for stroke in _strokes(path):
                pts = [(x0 + x * scale, y0 + y * scale) for x, y in stroke]
                if len(pts) == 1:
                    pts.append((pts[0][0] + 0.2, pts[0][1] + 0.2))
                pdf.polyline(pts)
    pdf.set_y(y0 + box_h + 4)
    pdf.set_font("DejaVu", "", 9)
    if cc.get("discussed_at"):
        write(4.5, f"Il professionista ha confermato di aver illustrato il modulo alla persona il {datetime_it(cc['discussed_at'])}.")
    else:
        write(4.5, "Il professionista non ha ancora confermato di aver illustrato il modulo alla persona.")
    return bytes(pdf.output())


def build_router(db, current_person, current_psy, jwt_secret: str, jwt_alg: str) -> APIRouter:
    router = APIRouter()
    fernet = Fernet(os.environ["DATA_ENC_KEY"].encode())

    def enc(obj) -> str:
        return fernet.encrypt(json.dumps(obj, ensure_ascii=False).encode()).decode()

    def dec(token: str):
        return json.loads(fernet.decrypt(token.encode()).decode())

    # ---------- dati dello studio ----------
    @router.get("/psy/me/studio")
    async def get_studio(psy: Annotated[dict, Depends(current_psy)]):
        studio = psy.get("studio") or {}
        return {"studio": {**STUDIO_DEFAULTS, **studio}, "complete": studio_complete(studio)}

    @router.put("/psy/me/studio")
    async def put_studio(data: StudioIn, psy: Annotated[dict, Depends(current_psy)]):
        studio = clean_studio(data)
        await db.psychologists.update_one({"_id": psy["_id"]}, {"$set": {"studio": studio, "updated_at": now_iso()}})
        return {"studio": studio, "complete": studio_complete(studio)}

    # ---------- comuni ----------
    def by_id(session_id: str) -> dict:
        if not ObjectId.is_valid(session_id):
            raise HTTPException(404, "Richiesta non trovata")
        return {"_id": ObjectId(session_id)}

    async def accepted(query: dict) -> dict:
        doc = await db.sessions.find_one(query)
        if not doc or request_status(Session.from_mongo(doc).match) != "accepted":
            raise HTTPException(404, "Richiesta non trovata")
        return doc

    def view(doc: dict, with_text: bool = True) -> dict:
        cc = doc.get("clinical_consent")
        out = {"status": status_of(cc)}
        if cc:
            out |= {
                "version": cc["version"],
                "text_sha256": cc["text_sha256"],
                "prepared_at": cc["prepared_at"],
                "signed_at": cc.get("signed_at"),
                "sts_opposition": cc.get("sts_opposition"),
                "discussed_at": cc.get("discussed_at"),
            }
            if with_text:
                out["text"] = dec(cc["text_enc"])
                if cc.get("signer_enc"):
                    out["signer_name"] = dec(cc["signer_enc"])
        return out

    def pdf_link(session_id: str, who: str) -> dict:
        exp = datetime.now(timezone.utc) + timedelta(minutes=PDF_LINK_MINUTES)
        token = jwt.encode({"purpose": "cc-pdf", "sid": session_id, "who": who, "exp": exp}, jwt_secret, algorithm=jwt_alg)
        return {"path": f"/clinical-consent/pdf/{token}"}

    # ---------- psicologo ----------
    async def psy_doc(session_id: str, psy: dict) -> dict:
        if not psy.get("albo_verified"):
            raise HTTPException(403, "Il tuo profilo è ancora in verifica")
        return await accepted({**by_id(session_id), "match.chosen_id": str(psy["_id"])})

    @router.get("/psy/requests/{session_id}/clinical-consent")
    async def psy_view(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        doc = await psy_doc(session_id, psy)
        return {
            **view(doc),
            "studio_complete": studio_complete(psy.get("studio")),
            "identity_shared": bool((doc.get("match") or {}).get("identity_shared_at")),
        }

    @router.post("/psy/requests/{session_id}/clinical-consent")
    async def prepare(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        doc = await psy_doc(session_id, psy)
        if (doc.get("clinical_consent") or {}).get("signed_at"):
            raise HTTPException(409, "Il consenso è già stato firmato")
        if not studio_complete(psy.get("studio")):
            raise HTTPException(409, "Prima completa i dati del tuo studio")
        p = await db.persons.find_one({"_id": ObjectId(doc["person_id"])}, {"identity_enc": 1})
        if not (doc.get("match") or {}).get("identity_shared_at") or not p or not p.get("identity_enc"):
            raise HTTPException(409, "La persona non ha ancora condiviso i suoi dati")
        ts = now_iso()
        ident = dec(p["identity_enc"])
        text = render(psy, psy["studio"], ident, date_it(ts))
        cc = {
            "version": CLINICAL_CONSENT_VERSION,
            "text_enc": enc(text),
            "signer_enc": enc(f"{ident['first_name']} {ident['last_name']}"),  # il nome che la persona può scrivere per firmare
            "text_sha256": hashlib.sha256(text.encode()).hexdigest(),
            "prepared_at": ts,
            "signed_at": None,
            "signature": None,
            "sts_opposition": None,
            "discussed_at": None,
        }
        # Si può rifare finché non è firmato (per esempio dopo aver corretto i dati dello studio)
        res = await db.sessions.update_one(
            {"_id": doc["_id"], "clinical_consent.signed_at": {"$in": [None]}}, {"$set": {"clinical_consent": cc}}
        )
        if res.matched_count == 0:
            raise HTTPException(409, "Il consenso è già stato firmato")
        return view({"clinical_consent": cc})

    @router.post("/psy/requests/{session_id}/clinical-consent/discussed")
    async def discussed(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        doc = await psy_doc(session_id, psy)
        if status_of(doc.get("clinical_consent")) not in ("signed", "discussed"):
            raise HTTPException(409, "La persona non ha ancora firmato")
        await db.sessions.update_one(
            {"_id": doc["_id"], "clinical_consent.discussed_at": None}, {"$set": {"clinical_consent.discussed_at": now_iso()}}
        )
        return view(await db.sessions.find_one({"_id": doc["_id"]}), with_text=False)

    @router.post("/psy/requests/{session_id}/clinical-consent/pdf-link")
    async def psy_pdf_link(session_id: str, psy: Annotated[dict, Depends(current_psy)]):
        doc = await psy_doc(session_id, psy)
        if status_of(doc.get("clinical_consent")) not in ("signed", "discussed"):
            raise HTTPException(409, "Il PDF è disponibile dopo la firma")
        return pdf_link(session_id, "psy:" + str(psy["_id"]))

    # Consensi firmati da persone che poi hanno cambiato psicologo o cancellato l'account (handover.py).
    # Anche senza verifica dell'Albo: sono documenti suoi, che deve conservare.
    @router.get("/psy/documents")
    async def documents(psy: Annotated[dict, Depends(current_psy)]):
        out = []
        async for d in db.consent_handover.find({"psy_id": str(psy["_id"])}).sort("delete_at", 1):
            cc = d["consent"]
            out.append({
                "id": str(d["_id"]),
                "signer_name": dec(cc["signer_enc"]) if cc.get("signer_enc") else None,
                "signed_at": cc["signed_at"],
                "delete_at": d["delete_at"],
                "downloaded_at": d.get("downloaded_at"),
            })
        return {"documents": out}

    @router.post("/psy/documents/{doc_id}/pdf-link")
    async def document_link(doc_id: str, psy: Annotated[dict, Depends(current_psy)]):
        if not ObjectId.is_valid(doc_id) or not await db.consent_handover.find_one({"_id": ObjectId(doc_id), "psy_id": str(psy["_id"])}):
            raise HTTPException(404, "Il documento non c'è più")
        return pdf_link(doc_id, "kept:" + str(psy["_id"]))

    # ---------- persona ----------
    async def person_doc(session_id: str, person: Person) -> dict:
        return await accepted({**by_id(session_id), "person_id": person.id})

    @router.get("/sessions/{session_id}/clinical-consent")
    async def person_view(session_id: str, person: Annotated[Person, Depends(current_person)]):
        return view(await person_doc(session_id, person))

    @router.post("/sessions/{session_id}/clinical-consent/sign")
    async def sign(session_id: str, data: SignIn, person: Annotated[Person, Depends(current_person)]):
        doc = await person_doc(session_id, person)
        cc = doc.get("clinical_consent")
        if status_of(cc) == "none":
            raise HTTPException(404, "Non c'è nessun consenso da firmare")
        if cc.get("signed_at"):
            raise HTTPException(409, "Hai già firmato questo consenso")
        if data.text_sha256 != cc["text_sha256"]:
            raise HTTPException(409, "Il modulo è stato aggiornato: rileggilo prima di firmare")
        paths = [p for p in data.signature.paths if p.strip()]
        typed = (data.signature.typed_name or "").strip()
        if paths:
            if data.signature.width <= 0 or data.signature.height <= 0:
                raise HTTPException(400, "Manca la firma")
            signature = {"paths": paths, "width": data.signature.width, "height": data.signature.height}
        elif typed and cc.get("signer_enc"):
            signer = dec(cc["signer_enc"])
            if not same_name(typed, signer):
                raise HTTPException(400, f"Per firmare scrivi il tuo nome e cognome: {signer}")
            signature = {"typed": True}  # il nome resta solo cifrato, in signer_enc
        else:
            raise HTTPException(400, "Manca la firma")
        res = await db.sessions.update_one(
            {"_id": doc["_id"], "clinical_consent.text_sha256": cc["text_sha256"], "clinical_consent.signed_at": None},
            {
                "$set": {
                    "clinical_consent.signed_at": now_iso(),
                    "clinical_consent.signature": signature,
                    "clinical_consent.sts_opposition": data.sts_opposition,
                }
            },
        )
        if res.matched_count == 0:
            raise HTTPException(409, "Il modulo è stato aggiornato: rileggilo prima di firmare")
        return view(await db.sessions.find_one({"_id": doc["_id"]}), with_text=False)

    @router.post("/sessions/{session_id}/clinical-consent/pdf-link")
    async def person_pdf_link(session_id: str, person: Annotated[Person, Depends(current_person)]):
        doc = await person_doc(session_id, person)
        if status_of(doc.get("clinical_consent")) not in ("signed", "discussed"):
            raise HTTPException(409, "Il PDF è disponibile dopo la firma")
        return pdf_link(session_id, "person:" + person.id)

    # ---------- PDF (link valido 5 minuti, così si apre anche fuori dall'app) ----------
    @router.get("/clinical-consent/pdf/{token}")
    async def pdf(token: str):
        try:
            claims = jwt.decode(token, jwt_secret, algorithms=[jwt_alg])
        except jwt.PyJWTError:
            raise HTTPException(404, "Link scaduto: torna nell'app e riprova")
        if claims.get("purpose") != "cc-pdf" or not ObjectId.is_valid(claims.get("sid", "")):
            raise HTTPException(404, "Link scaduto: torna nell'app e riprova")
        kind, _, owner = str(claims.get("who", "")).partition(":")
        field = {"person": "person_id", "psy": "match.chosen_id"}.get(kind)
        if kind == "kept":
            kept = await db.consent_handover.find_one_and_update(
                {"_id": ObjectId(claims["sid"]), "psy_id": owner}, {"$set": {"downloaded_at": now_iso()}}
            )
            cc = (kept or {}).get("consent")
        elif field:
            cc = (await accepted({"_id": ObjectId(claims["sid"]), field: owner})).get("clinical_consent")
        else:
            raise HTTPException(404, "Link scaduto: torna nell'app e riprova")
        if status_of(cc) not in ("signed", "discussed"):
            raise HTTPException(404, "Link scaduto: torna nell'app e riprova")
        typed = (cc.get("signature") or {}).get("typed")
        body = build_pdf(dec(cc["text_enc"]), cc, dec(cc["signer_enc"]) if typed else None)
        return Response(
            body,
            media_type="application/pdf",
            headers={"Content-Disposition": 'inline; filename="consenso-informato.pdf"', "Cache-Control": "no-store"},
        )

    return router
