"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const CreateCharacter_1 = require("./game/CreateCharacter");
const Progression_1 = require("./game/Progression");
const character = (0, CreateCharacter_1.createCharacter)({
    name: "Darwin",
    race: "Land Squid",
    class: "Battle-Felon",
    seed: "asd",
});
console.log(character.Traits);
console.log(character.Stats);
console.log(character.Equips);
// Simulate one hour immediately.
const result = (0, Progression_1.advanceCharacter)(character, 23_600_000);
console.log(character.Traits);
console.log(character.Equips);
console.log(character.kill);
console.log(result.events.slice(-10));
