import type { CharacterState } from "./CharacterState";
import { createRandom } from "./Random";
import { levelUpTime } from "./Progression";

export function createCharacter(options: {
    name: string;
    race: string;
    class: string;
    seed: string;
}): CharacterState {
    const random = createRandom(options.seed);
    const initialSeed = random.getState();

    // Roll three six-sided dice for each primary stat.
    const rollStat = () =>
        3 + random.nextInt(6) + random.nextInt(6) + random.nextInt(6);

    const stats: CharacterState["Stats"] = {
        STR: rollStat(),
        CON: rollStat(),
        DEX: rollStat(),
        INT: rollStat(),
        WIS: rollStat(),
        CHA: rollStat(),
        "HP Max": 0,
        "MP Max": 0,
    };

    stats["HP Max"] = random.nextInt(8) + Math.floor(stats.CON / 6);
    stats["MP Max"] = random.nextInt(8) + Math.floor(stats.INT / 6);

    // Find the highest primary stat, preserving the original tie order.
    const primeStats = ["STR", "CON", "DEX", "INT", "WIS", "CHA"] as const;
    let bestStat: (typeof primeStats)[number] = "STR";

    for (const stat of primeStats) {
        if (stats[stat] > stats[bestStat]) {
            bestStat = stat;
        }
    }

    stats.best = bestStat;
    stats.seed = [...initialSeed];

    const now = new Date();
    const timestamp = now.getTime();
    const date = now.toString();

    return {
        Traits: {
            Name: options.name,
            Race: options.race,
            Class: options.class,
            Level: 1,
        },

        Stats: stats,

        Equips: {
            Weapon: "Sharp Rock",
            Shield: "",
            Helm: "",
            Hauberk: "-3 Burlap",
            Brassairts: "",
            Vambraces: "",
            Gauntlets: "",
            Gambeson: "",
            Cuisses: "",
            Greaves: "",
            Sollerets: "",
        },

        Inventory: [["Gold", 0]],
        Spells: [],

        // Current activity and pending introductory activities.
        task: "",
        kill: "Loading....",
        queue: [
            "task|10|Experiencing an enigmatic and foreboding night vision",
            "task|6|Much is revealed about that wise old bastard you'd underestimated",
            "task|6|A shocking series of events leaves you alone and bewildered, but resolute",
            "task|4|Drawing upon an unrealized reserve of determination, you set out on a long and dangerous journey",
            "plot|2|Loading",
        ],

        tasks: 0,
        elapsed: 0,

        TaskBar: { position: 0, max: 2000 },
        ExpBar: { position: 0, max: levelUpTime(1) },
        QuestBar: { position: 0, max: 1 },
        PlotBar: { position: 0, max: 26 },
        EncumBar: { position: 0, max: stats.STR + 10 },

        act: 0,
        bestplot: "Prologue",
        Quests: [],
        questmonster: "",

        bestequip: "Sharp Rock",
        beststat: `${bestStat} ${stats[bestStat]}`,

        // The original web port starts gameplay from its pre-roll snapshot.
        dna: [...initialSeed],
        seed: [...initialSeed],

        birthday: date,
        birthstamp: timestamp,
        date,
        stamp: timestamp,
    };
}