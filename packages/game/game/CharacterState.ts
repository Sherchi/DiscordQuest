/**
 * Based on the character built by sold() in Eric Fredricksen's pq-web port,
 * with fields later populated by main.js. Upstream reference commit:
 * 3e9431b38cb54647530197501a29b8cce6c9f4f4.
 *
 * Keep the original field names during extraction. These declarations describe
 * data; they do not roll stats, run timers, create characters, or write files.
 * Keep upstream copyright/license notices with any upstream code you copy.
 */

export type PrimeStat = "STR" | "CON" | "DEX" | "INT" | "WIS" | "CHA";

/** Current internal state of the existing Alea random-number generator. */
export type RandomState = [s0: number, s1: number, s2: number, carry: number];

export interface CharacterTraits {
	Name: string;
	Race: string;
	Class: string;
	Level: number;
}

export interface CharacterStats {
	STR: number;
	CON: number;
	DEX: number;
	INT: number;
	WIS: number;
	CHA: number;
	"HP Max": number;
	"MP Max": number;

	/** Metadata the original stat-rolling code attaches to this object. */
	seed?: RandomState;
	best?: PrimeStat;
}

export interface CharacterEquipment {
	Weapon: string;
	Shield: string;
	Helm: string;
	Hauberk: string;
	/** Preserve the upstream spelling so existing property accesses keep working. */
	Brassairts: string;
	Vambraces: string;
	Gauntlets: string;
	Gambeson: string;
	Cuisses: string;
	Greaves: string;
	Sollerets: string;
}

/** An existing inventory row, for example ["Gold", 50] or ["orc snout", 2]. */
export type InventoryEntry = [name: string, quantity: number];

/** Ranks remain Roman numeral strings, for example ["Revolting Cloud", "CLXXIV"]. */
export type SpellEntry = [name: string, rank: string];

export interface ProgressState {
	/** Progress already made. Units depend on which counter owns this object. */
	position: number;
	/** Target required to finish. Uses the same units as position. */
	max: number;

	/** Optional display values computed by the existing ProgressBar helper. */
	percent?: number;
	remaining?: number;
	time?: string;
	hint?: string;
}

/** Optional connection details used by the original web edition's online mode. */
export interface LegacyRealmConnection {
	realm: string;
	host: string;
	passkey?: number;
}

export interface CharacterState {
	Traits: CharacterTraits;
	Stats: CharacterStats;
	Equips: CharacterEquipment;

	/** The existing logic expects Gold to be the first inventory row. */
	Inventory: InventoryEntry[];
	Spells: SpellEntry[];

	/** Internal action code, such as "heading", "sell", or "kill|...". */
	task: string;
	/** Human-readable current activity, such as "Executing a Goblin...". */
	kill: string;
	/** Pending encoded tasks, including the introductory story sequence. */
	queue: string[];
	/** Number of completed activities. */
	tasks: number;
	/** Completed-activity time in seconds, as recorded by the original game. */
	elapsed: number;

	/** Current task progress and duration in MILLISECONDS. */
	TaskBar: ProgressState;
	/** Experience progress and target in the original game's seconds-based units. */
	ExpBar: ProgressState;
	/** Quest progress and target in the original game's seconds-based units. */
	QuestBar: ProgressState;
	/** Plot progress and target in the original game's seconds-based units. */
	PlotBar: ProgressState;
	/** Carried load and capacity in the original game's cubits. */
	EncumBar: ProgressState;

	/** 0 is the prologue; subsequent numbers are acts. */
	act: number;
	bestplot: string;
	/** The final entry is the current quest; earlier entries are completed quests. */
	Quests: string[];
	questmonster: string;
	questmonsterindex?: number;
	bestquest?: string;

	/** Display summaries populated or refreshed by the existing game. */
	bestequip: string;
	beststat: string;
	bestspell?: string;

	/** Initial generation state retained by the original character format. */
	dna: RandomState;
	/** Current generator state: preserve this to continue the same random sequence. */
	seed: RandomState;

	/** Original human-readable creation date and Unix creation timestamp in ms. */
	birthday: string;
	birthstamp: number;
	/** Original human-readable save date and Unix save timestamp in ms. */
	date: string;
	stamp: number;

	/** Optional fields populated by other parts of the original web client. */
	log?: Record<string, string>;
	saveName?: string;
	motto?: string;
	guild?: string;
	online?: LegacyRealmConnection;
}

/**
 * The new saved-file wrapper. Keeping metadata outside character preserves the
 * shape expected by the original game functions.
 *
 * This is a TypeScript contract, not runtime validation of JSON read from disk.
 */
export interface CharacterSave {
	/** Change only when implementing a new save format and its migration. */
	schemaVersion: 1;
	/**
   * Unix timestamp in milliseconds THROUGH WHICH the character was simulated.
   * Set at creation, then move it forward with successfully simulated time.
   * Viewing or saving alone must not move it forward.
   */
	lastSimulatedAtMs: number;
	character: CharacterState;
}

/** Ownership/accounting wrapper; the original character engine shape stays intact. */
export interface CharacterRecord extends CharacterSave {
	guildId: string;
	userId: string;
	guildContributionTotal: number;
}
