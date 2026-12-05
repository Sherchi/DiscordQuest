import { createCharacter } from "./game/CreateCharacter";

const character = createCharacter({
  name: "Darwin",
  race: "Land Squid",
  class: "Battle-Felon",
  seed: "example-character",
});

console.log(character.Traits);
console.log(character.Stats);
console.log(character.Equips);