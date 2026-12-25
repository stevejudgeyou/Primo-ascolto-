"""Il consenso firmato resta allo psicologo quando la persona va via (regola di Stefano, 25/12/2026).

I documenti clinici vanno tenuti 5 anni, e a conservarli è lo psicologo, non l'app. Se la persona sceglie un altro
psicologo o cancella il suo account, il racconto, la chat e l'incontro si cancellano subito. Il solo consenso firmato
resta HANDOVER_DAYS giorni a disposizione dello psicologo che l'ha fatto firmare, che lo scarica; poi si cancella.

La copia è cifrata come prima e non contiene collegamenti al racconto o all'account della persona.
"""
from datetime import datetime, timedelta, timezone

from push import notify_later

HANDOVER_DAYS = 30


def now() -> datetime:
    return datetime.now(timezone.utc)


async def keep_signed_consent(db, session_doc: dict) -> bool:
    """Mette da parte il consenso firmato. Va chiamata con il documento com'era prima della cancellazione.

    Si può ripetere senza creare doppioni: conta la coppia psicologo + impronta del testo.
    """
    cc = session_doc.get("clinical_consent") or {}
    psy_id = (session_doc.get("match") or {}).get("chosen_id")
    if not cc.get("signed_at") or not psy_id:
        return False
    ts = now()
    res = await db.consent_handover.update_one(
        {"psy_id": psy_id, "consent.text_sha256": cc["text_sha256"]},
        {"$setOnInsert": {
            "consent": cc,
            "created_at": ts.isoformat(),
            "delete_at": (ts + timedelta(days=HANDOVER_DAYS)).isoformat(),
            "downloaded_at": None,
        }},
        upsert=True,
    )
    if res.upserted_id:
        notify_later(db, "psy", psy_id, "psy_document")
    return True


async def drop_expired(db, at: datetime) -> int:
    return (await db.consent_handover.delete_many({"delete_at": {"$lte": at.isoformat()}})).deleted_count


async def delete_for_psychologist(db, psy_id: str) -> None:
    await db.consent_handover.delete_many({"psy_id": psy_id})
