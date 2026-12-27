from pydantic import BaseModel, ConfigDict, Field


class CharacterSnapshot(BaseModel):
    model_config = ConfigDict(
        strict=True,
        extra="forbid",
        frozen=True
    )

    guild_id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    user_id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")

    level: int = Field(ge=1)
    current_gold: int = Field(ge=0)

    guild_contribution_total: float = Field(
        ge=0,
        allow_inf_nan=False
    )

    lifetime_gold: int | None = Field(default=None, ge=0)
    items_sold: int | None = Field(default=None, ge=0)
    quests_completed: int | None = Field(default=None, ge=0)

    @property
    def character_key(self) -> tuple[str, str]:
        return self.guild_id, self.user_id