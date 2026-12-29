from pathlib import Path

from discordquest_analytics.models.character import CharacterSnapshot


def test_example_includes_every_snapshot_field():
    path = Path(__file__).parents[1] / "examples" / "character.json"
    character = CharacterSnapshot.model_validate_json(path.read_bytes())
    assert character.model_fields_set == set(CharacterSnapshot.model_fields)
