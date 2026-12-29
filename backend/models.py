import unicodedata
from typing import Annotated, List, Optional

from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from datacrypt import open_person_doc, seal_person_doc

PyObjectId = Annotated[str, BeforeValidator(lambda v: str(v) if isinstance(v, ObjectId) else v)]


class BaseDocument(BaseModel):
    model_config = ConfigDict(populate_by_name=True)
    id: Optional[PyObjectId] = Field(default=None, alias="_id")

    @classmethod
    def from_mongo(cls, doc: dict):
        return cls.model_validate(doc)

    def to_mongo(self) -> dict:
        data = self.model_dump(by_alias=True, exclude={"id"})
        if self.id:
            data["_id"] = ObjectId(self.id)
        return data


class Signature(BaseModel):
    """Firma disegnata (paths) oppure, per chi non può disegnare, il proprio nome scritto con la tastiera (typed_name)."""
    paths: List[Annotated[str, Field(max_length=20000)]] = Field(default=[], max_length=200)  # SVG "d", one per stroke
    width: float = Field(default=0, ge=0, le=4000)
    height: float = Field(default=0, ge=0, le=4000)
    typed_name: Optional[str] = Field(default=None, max_length=120)


def same_name(a: str, b: str) -> bool:
    """Confronta due nomi senza badare a maiuscole, accenti, apostrofi e spazi."""
    def norm(s: str) -> str:
        return "".join(c for c in unicodedata.normalize("NFKD", s).casefold() if c.isalnum())

    # Un nome fatto solo di simboli o emoji resta confrontabile così com'è
    na, nb = norm(a), norm(b)
    return na == nb if na or nb else a.split() == b.split()


class Consent(BaseModel):
    version: str
    text_sha256: str
    signature: Signature
    signed_at: str  # ISO, server time


class Recovery(BaseModel):
    """Codice per rientrare da un altro telefono: qui c'è solo l'impronta (vedi recovery.py)."""
    hash: str
    created_at: str


class Person(BaseDocument):
    alias: str
    age_confirmed_at: str
    created_at: str
    consent: Optional[Consent] = None
    recovery: Optional[Recovery] = None
    story_deleted_at: Optional[str] = None  # l'ultimo racconto cancellato perché nessuno l'ha accettato in tempo (retention.py)
    last_seen_at: Optional[str] = None  # ultimo giorno di utilizzo: dopo 12 mesi senza, l'account si cancella
    token_version: int = 0  # cresce quando si rientra con il codice: gli accessi di prima non valgono più

    @classmethod
    def from_mongo(cls, doc: dict) -> "Person":
        # Il nome scelto è cifrato nel database (datacrypt.py): qui torna leggibile, solo in memoria
        return cls.model_validate(open_person_doc(doc))

    def to_mongo(self) -> dict:
        return seal_person_doc(super().to_mongo())
