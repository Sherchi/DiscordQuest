import pytest

from pydantic import ValidationError
from discordquest_analytics.models.character import CharacterSnapshot

def test_validate_character():
    baseLevel = 10;
    testGuildId = "1bu1i230"

    character = CharacterSnapshot(
        guild_id=testGuildId,
        user_id="456",
        level=baseLevel,
        current_gold=100,
        guild_contribution_total=50.5
    )

    assert character.level == baseLevel
    assert character.guild_id == testGuildId
    assert character.character_key == (testGuildId,"456")


def test_negative_level():
    with pytest.raises(ValidationError):
        CharacterSnapshot(
            guild_id="123",
            user_id="456",
            level=-1,
            current_gold=100,
            guild_contribution_total=50.5
        )

def test_negative_gold():
    with pytest.raises(ValidationError):
        CharacterSnapshot(
            guild_id="123",
            user_id="456",
            level=1,
            current_gold=-100,
            guild_contribution_total=50.5
        )