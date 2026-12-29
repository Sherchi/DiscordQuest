import pytest
from pydantic import ValidationError

from discordquest_analytics.models.equipment import Equipment


def test_equipment_round_trip():
    slots = dict.fromkeys(
        "Weapon Shield Helm Hauberk Brassairts Vambraces Gauntlets Gambeson "
        "Cuisses Greaves Sollerets".split(),
        "",
    )
    slots["Weapon"] = "Sword"
    assert Equipment.model_validate(slots).model_dump() == slots

    del slots["Shield"]
    with pytest.raises(ValidationError, match="Shield"):
        Equipment.model_validate(slots)
