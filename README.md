# DiscordQuest

A local, persistent Progress Quest character simulator. The Discord integration
can use the same creation, progression, and storage functions later.

Use Node.js 22 or later. Install dependencies:

```sh
npm ci
```

Run your own console program with automatic restarts after source edits:

```sh
npm run dev
```

Or run it without a watcher:

```sh
npm start
```

The program loads `saves/character.json`, creates a character if that file does
not exist, catches up elapsed time, then updates and saves about once per second.
Press Ctrl+C to save and stop. On the next launch it resumes the same character.
Source edits in watch mode also restart against the existing save.

Creation defaults (name, race, class, and the example seed) are in `main.ts`.
They apply only when creating a missing save. To try another save file:

```sh
npm start -- --save saves/another-character.json
```

Run one catch-up/update and exit, useful for checking saves:

```sh
npm start -- --once
```

Run one process per save file. JSON snapshots are written to a temporary file
and renamed into place; invalid data and unsupported versions are reported
instead of being replaced with a new character. Keep saves if you want to retain
progress; they are deliberately excluded from Git.

Type checking does not generate JavaScript files:

```sh
npm run typecheck
npm test
```

The tests cover elapsed-time consistency, independent characters, save/load,
mid-activity resume, the millisecond display fix, and command-line restart/error
behavior. They use temporary directories, separate from your normal save.

## Files

- `game/CharacterState.ts`: saved character types and versioned save wrapper.
- `game/CreateCharacter.ts`: seeded initialization.
- `game/GameData.ts`: shared content tables.
- `game/Random.ts`: per-character random generator.
- `game/Progression.ts`: time-driven simulation, with no file or network access.
- `game/SaveLoad.ts`: validation and JSON snapshot storage.
- `main.ts`: your console entry point, wall-clock scheduling, and display.
- `reference/`: upstream code kept as a reference; it is not the entry point.

The current 1.1 level-growth curve is preserved. Upstream Progress Quest source
and data retain their copyright and permission notices in the relevant files.
