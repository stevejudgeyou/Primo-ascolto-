"""Step 8: approvazione degli psicologi dopo il controllo dell'Albo (finché non c'è il pannello admin, Step 11).

Uso (dalla cartella backend):
  .venv/bin/python admin_psy.py lista              # profili in verifica
  .venv/bin/python admin_psy.py approva EMAIL      # dopo aver controllato l'Albo
  .venv/bin/python admin_psy.py revoca EMAIL       # toglie la verifica: non viene più proposto
  .venv/bin/python admin_psy.py crea-admin EMAIL   # crea (o reimposta) l'accesso al pannello: chiede la password
  .venv/bin/python admin_psy.py azzera-codice EMAIL  # telefono e codici di riserva persi: il secondo codice si rifà da capo

Prima di approvare: cerca nome e numero sull'Albo dell'Ordine regionale indicato.
"""
import getpass
import sys
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv(Path(__file__).parent / ".env")
import os  # noqa: E402


def main(argv):
    db = MongoClient(os.environ["MONGO_URL"])[os.environ["DB_NAME"]]
    cmd = argv[1] if len(argv) > 1 else ""
    if cmd == "lista":
        pending = list(db.psychologists.find({"demo": False, "albo_verified": False}).sort("created_at", 1))
        if not pending:
            print("Nessun profilo in verifica.")
        for p in pending:
            print(f"- {p['name']} | {p['email']} | Albo {p['albo_region']} n. {p['albo_number']} | iscritto il {p['created_at'][:10]}")
        return 0
    if cmd in ("approva", "revoca") and len(argv) == 3:
        email = argv[2].strip().lower()
        verified = cmd == "approva"
        res = db.psychologists.update_one(
            {"email": email, "demo": False},
            {
                "$set": {"albo_verified": verified, "verified_at": datetime.now(timezone.utc).isoformat() if verified else None},
                "$unset": {"verified_as": ""},
            },
        )
        if res.matched_count == 0:
            print(f"Nessuno psicologo con email {email}")
            return 1
        print(("Approvato: " if verified else "Verifica revocata: ") + email)
        return 0
    if cmd == "crea-admin" and len(argv) == 3:
        from psy import hash_password, norm_email  # noqa: E402

        email = norm_email(argv[2])
        password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Password (almeno 12 caratteri): ")
        if len(password) < 12:
            print("Password troppo corta: almeno 12 caratteri.")
            return 1
        if not os.environ.get("ADMIN_PASSWORD") and getpass.getpass("Ripeti la password: ") != password:
            print("Le password non coincidono.")
            return 1
        db.admins.update_one(
            {"email": email},
            {"$set": {"email": email, "password_hash": hash_password(password), "failed_logins": 0, "locked_until": None},
             "$inc": {"sv": 1},  # chiude gli accessi aperti con la password vecchia; il secondo codice resta
             "$setOnInsert": {"created_at": datetime.now(timezone.utc).isoformat()}},
            upsert=True,
        )
        print(f"Accesso al pannello pronto per {email}")
        return 0
    if cmd == "azzera-codice" and len(argv) == 3:
        from admin_2fa import RESET  # noqa: E402
        from psy import norm_email  # noqa: E402

        email = norm_email(argv[2])
        if db.admins.update_one({"email": email}, RESET).matched_count == 0:
            print(f"Nessun accesso al pannello con email {email}")
            return 1
        print(f"Secondo codice azzerato per {email}: si attiva di nuovo al prossimo accesso, dopo la password.")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))
