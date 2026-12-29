import pytest

from discordquest_analytics.models.character import CharacterAttributes


@pytest.mark.parametrize(
    "scores, expected",
    [
        ((1, 2, 3, 4, 5, 6), "charisma"),
        ((1, 7, 3, 7, 5, 6), "constitution"),
        ((0, 0, 0, 0, 0, 0), "strength"),
    ],
)
def test_highest_attribute(scores, expected):
    stats = CharacterAttributes(
        strength=scores[0],
        constitution=scores[1],
        dexterity=scores[2],
        intelligence=scores[3],
        wisdom=scores[4],
        charisma=scores[5],
        max_HP=100,
        max_MP=200,
    )
    assert stats.highest_attribute == expected
