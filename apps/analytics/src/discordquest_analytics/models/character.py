from pydantic import BaseModel, ConfigDict, Field
from .equipment import Equipment


class CharacterAttributes(BaseModel):
        model_config = ConfigDict(
            strict=True,
            extra="forbid",
            frozen=True
        )

        strength: int = Field(ge=0)
        constitution: int = Field(ge=0)
        dexterity: int = Field(ge=0)
        intelligence: int = Field(ge=0)
        wisdom: int = Field(ge=0)
        charisma: int = Field(ge=0)

        max_HP: int = Field(ge=0)
        max_MP: int = Field(ge=0)

        @property
        def total_stats(self) -> int:
            total = (
                self.strength 
                + self.constitution 
                + self.dexterity
                + self.intelligence
                + self.wisdom
                + self.charisma
            )
            
            return total

        @property
        def highest_attribute(self) -> tuple[str,int]:
            """Return the strongest primary attribute, breaking ties in declaration order."""
            primary = (
                "strength", "constitution", "dexterity",
                "intelligence", "wisdom", "charisma",
            )
            stat_amount = max(self.charisma,self.wisdom,self.intelligence,self.dexterity,self.constitution,self.strength)
            return (max(primary, key=lambda name: getattr(self, name)),stat_amount)


class CharacterSnapshot(BaseModel):
    model_config = ConfigDict(
        strict=True,
        extra="forbid",
        frozen=True
    )

    guild_id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    user_id: str = Field(pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(min_length=1, max_length=80, pattern=r"\S")
    character_class: str = Field(min_length=1)
    race: str = Field(min_length= 1)
    tasks_completed: int = Field(ge=0)
    elapsed_seconds: int = Field(ge=0)
    act: int = Field(ge=1)
    created_at_ms: int = Field(ge=0)

    stats: CharacterAttributes
    equipment: Equipment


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

    @property
    def activities_per_hour(self) -> float:
        perHour = self.tasks_completed/self.elapsed_seconds*3600
        return perHour
