import {
  createPlayerCharacter,
  getPlayerCharacter,
} from "./game/CharacterService";

async function main() {
  const player = {
    guildId: "server-123",
    userId: "user-456",
  };

  let character = await getPlayerCharacter(player);

  if (!character) {
    character = await createPlayerCharacter({
      ...player,
      name: "Darwin",
      race: "Land Squid",
      class: "Battle-Felon",
    });
  }

  console.table(character.Traits);
  console.log("Activity:", character.kill);
  console.log("Experience:", character.ExpBar);
  console.log("Equipment:", character.Equips);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});