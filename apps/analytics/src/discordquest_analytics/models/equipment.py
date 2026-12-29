from pydantic import BaseModel, ConfigDict


class Equipment(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", frozen=True)

    Weapon: str
    Shield: str
    Helm: str
    Hauberk: str
    Brassairts: str
    Vambraces: str
    Gauntlets: str
    Gambeson: str
    Cuisses: str
    Greaves: str
    Sollerets: str
