import { createCharacter } from "./game/CreateCharacter";
import { advanceCharacter } from "./game/Progression";

const character = createCharacter({
  name: "Darwin",
  race: "Land Squid",
  class: "Battle-Felon",
  seed: "example-character",
});
    
console.log(character.Traits);
console.log(character.Stats);
console.log(character.Equips);

// Simulate one hour immediately.
const result = advanceCharacter(character, 3_600_000);

console.log(character.Traits);
console.log(character.Equips);
console.log(character.kill);
console.log(result.events.slice(-10));