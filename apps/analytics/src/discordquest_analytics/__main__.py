from pathlib import Path
from .models.character import CharacterSnapshot

def main() -> None:
    path = Path("examples/character.json")

    testChar = CharacterSnapshot.model_validate_json(path.read_text(encoding="utf-8"))

    print(testChar)
    print(testChar.character_key)
    print(testChar.model_dump_json(indent=4))



if __name__ == "__main__":
    main()