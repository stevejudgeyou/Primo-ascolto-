from typing import Annotated, List, Optional

from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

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
    paths: List[Annotated[str, Field(max_length=20000)]] = Field(max_length=200)  # SVG "d", one per stroke
    width: float = Field(ge=0, le=4000)
    height: float = Field(ge=0, le=4000)


class Consent(BaseModel):
    version: str
    text_sha256: str
    signature: Signature
    signed_at: str  # ISO, server time


class Person(BaseDocument):
    alias: str
    age_confirmed_at: str
    created_at: str
    consent: Optional[Consent] = None
