/**
 * Shared guild quest content, following GameData.ts's readonly table style.
 * Every guild can use the same opening sequence and generation tables.
 * Each guild keeps its current quest and progress in its own state.
 */

/** Each table supplies one kind of fragment for a generated quest name. */
export interface GuildQuestNameParts {
	readonly Adjective: readonly string[];
	readonly Event: readonly string[];
	readonly Theme: readonly string[];
	readonly Campaign: readonly string[];
	readonly Codename: readonly string[];
	readonly Subtitle: readonly string[];

	readonly PlaceAdjective: readonly string[];
	readonly Place: readonly string[];
	readonly PlaceAction: readonly string[];

	readonly EnemyAdjective: readonly string[];
	readonly Enemy: readonly string[];
	readonly EnemyAction: readonly string[];

	readonly ItemAdjective: readonly string[];
	readonly Artifact: readonly string[];
	readonly ArtifactAction: readonly string[];
}

/** A fixed quest resolved for a particular guild level at the time of lookup. */
export interface GuildQuestDefinition {
	readonly id: string;
	readonly name: string;
	/** Required contribution POINTS, not points/hour or a duration. */
	readonly contribution: number;
}

const QUEST_COST_GROWTH = 1.2;

export interface GuildQuestData {
	/** Exactly 100 opening quests, ordered by increasing narrative scale. */
	readonly Quests: readonly string[];

	/** Tokens in braces match keys in NameParts. */
	readonly Templates: readonly string[];
	readonly NameParts: GuildQuestNameParts;
}

/**
 * Quest 1 is GK.Quests[0]; quest 100 is GK.Quests[99].
 * Keep the opening quest order when using a shared sequence for all guilds.
 *
 * For quest 101 onward, a future generator can choose a Templates entry and
 * replace each {Token} with a choice from GK.NameParts[Token]. These are
 * complete name fragments: add no articles or pluralization beyond the template.
 *
 * Example combinations:
 *   Operation: Borrowed Thunder
 *   The Unscheduled Reckoning of Cosmic Paperwork
 *   Defend the Astral Citadel: The Gods Have Delegated
 *   Recover the Primordial Bucket of Infinite Consequences
 *
 * Names and their ordering suggest scale; they do not set numeric difficulty.
 * getGuildQuestDefinition(id, guildLevel) resolves required work using getQuestCost.
 * A running quest snapshots that value as target when it starts.
 * Generated names can recur unless that code chooses to track previous names.
 * These tables are readonly in TypeScript; they are not frozen at runtime.
 */
export const GK: GuildQuestData = {
	Quests: [
		// 1-10: A guild with a notice board and a manageable number of problems.
		"Find Somewhere to Put the Notice Board",
		"Evict the Rats from the Welcome Mat",
		"Recover the Guild's Only Bucket",
		"Settle the Matter of the Missing Biscuits",
		"Teach the Training Dummy Some Manners",
		"Escort the Supply Cart Across the Street",
		"Inspect the Cellar's Suspicious Second Cellar",
		"Retrieve the Banner from an Uncooperative Tree",
		"Survive the Guild Hall's First Inspection",
		"Defend the Guild Hall from Its First Hobo Raid",

		// 11-20: The village discovers that the guild accepts complaints.
		"Establish a Patrol That Goes Past the Tavern",
		"Clear the Bandits from the Old Toll Road",
		"Stop the Mill from Grinding Out Skeletons",
		"Return the Village Well to Its Original Dimension",
		"Negotiate Visiting Hours with the Graveyard",
		"Convince the Bridge Troll to Accept Exact Change",
		"Break Up the Cult Behind the Cheese Shop",
		"Defend the Harvest from a Very Organized Scarecrow",
		"Drive the Goblin Warband Out of the Valley",
		"Retire the Baron's Pet Ogre",

		// 21-30: Frontier expeditions, regional threats, and larger teeth.
		"Secure the Pass of Inconvenient Ambushes",
		"Reopen the Mines Beneath the Abandoned Keep",
		"Escort the Caravan Through the Howling Marsh",
		"Put an End to the Bandit King's Toll Collection",
		"Recover the Charter from the Sunken Monastery",
		"Silence the Bell That Wakes the Dead",
		"Break the Siege of the Border Fort",
		"Deal with the Hydra's Growing Management Team",
		"Take the Warlord's Fortress Before Winter",
		"Keep the Young Dragon Out of the Provincial Treasury",

		// 31-40: Matters of state become matters for the guild.
		"Light the Watchfires Along the Northern Frontier",
		"Keep the Royal Roads Open During Undead Season",
		"Dislodge the Necromancer from the Royal Crypts",
		"Settle the Succession Without Adding More Ghosts",
		"Shatter the Iron Host at the Capital Gates",
		"Recover the Crown from the Mountain Giants",
		"Bring Down the Fortress That Walks",
		"Break the Witch Queen's Sevenfold Curse",
		"Survive the Ancient Dragon's Tax Assessment",
		"Save the Kingdom Before the Map Is Reprinted",

		// 41-50: Several kingdoms would like to borrow the guild.
		"Reopen the Sea Lanes Through the Kraken's Territory",
		"Unite the Free Cities Against the Ashen Horde",
		"Recover the Lost Fleet from the Sea of Teeth",
		"Stop the Mountain Range from Marching South",
		"Break the Siege of the Seven Kingdoms",
		"Overthrow the Lich Emperor's Eternal Administration",
		"Close the Volcano That Is Recruiting Followers",
		"Keep the World Tree from Taking Root in the Capital",
		"Silence the Continental Doomsday Engine",
		"Drive the Dragon Sovereign Beyond the Edge of the Map",

		// 51-60: Problems best viewed from orbit.
		"Hold the Last Harbor Against the Worldstorm",
		"Convince the Ocean to Return the Coastline",
		"Stop the Plague That Infects Prophecies",
		"Recover the Sun from the Eclipse Cult",
		"Prevent the Moon from Hatching",
		"Put the Titan Beneath the Continent Back to Sleep",
		"Reassemble the Seasons in the Correct Order",
		"Break the World Serpent's Stranglehold",
		"Stop the Planet from Becoming a Summoning Circle",
		"Cancel the Apocalypse Before the Opening Ceremony",

		// 61-70: The world is no longer a sufficient quest area.
		"Establish a Beachhead on the Other Side of Reality",
		"Deliver an Eviction Notice to the Infernal Legions",
		"Recover the Stolen Gates of Heaven",
		"Break the Siege of the Elemental Thrones",
		"Convince the Plane of Fire to Stop Expanding",
		"Escort the World Through Hostile Astral Waters",
		"Reclaim the Afterlife from Its New Management",
		"Seal the Rift That Is Swallowing Entire Planes",
		"Overthrow the Sovereign of the Nine Hells",
		"Survive the War Between Heaven and Everything Else",

		// 71-80: The gods discover the guild's forwarding address.
		"Recover the Missing Names of the Gods",
		"Keep the Pantheon from Settling Its Differences Here",
		"Take the God of War's Weapons Away",
		"Break the Chains Around the Throne of Fate",
		"Defend the Hall Where Destinies Are Written",
		"Negotiate a Ceasefire with Death",
		"Rescue Tomorrow from the God That Ate It",
		"Depose the Pantheon That Owns the Stars",
		"Forge a New Sun in the First Flame",
		"Keep Creation Running While Its Maker Is Away",

		// 81-90: The laws of nature become negotiable.
		"Recover the Constellations from the Star Devourer",
		"Break the Siege of the Galactic Throne",
		"Stop the Void from Collecting the Remaining Galaxies",
		"Repair the Engine That Turns the Heavens",
		"Defend the Last Timeline from Its Abandoned Futures",
		"Recover History from Before It Was Written",
		"Put the Laws of Nature Back into Effect",
		"Contain the War Between Possible Universes",
		"Close the Maw Beneath the Multiverse",
		"Prevent Existence from Failing Its Final Inspection",

		// 91-100: There is no larger map, but there is still more paperwork.
		"Reopen the Road Beyond the End of Time",
		"Find Whoever Keeps Unmaking the Multiverse",
		"Rescue Cause and Effect from Their Separate Captors",
		"Lay Siege to the Place Where Endings Are Made",
		"Recover the First Word from Before Creation",
		"Defeat the Thing That Dreamed the Void",
		"Stop the Author of Reality from Starting Over",
		"Keep Nothingness from Becoming Permanent",
		"Hold the Line After the Last Possible Ending",
		"Deal with Whatever Comes After Everything",
	],

	/**
	 * Choose a template, then a fragment for each token it contains.
	 * Actions have separate pools so their targets remain grammatically compatible.
	 * For example, PlaceAction pairs with Place, not with Enemy or Artifact.
	 */
	Templates: [
		"The {Adjective} {Event} of {Theme}",
		"{Event} of {Theme}",
		"{Adjective} {Event}: {Subtitle}",
		"{Event}: {Subtitle}",
		"{Campaign}: {Codename}",
		"{Campaign}: {Adjective} {Event}",
		"{Campaign} of {Theme}",
		"{Campaign} at the {PlaceAdjective} {Place}",
		"{Event} at the {PlaceAdjective} {Place}",
		"The {PlaceAdjective} {Place} {Event}",
		"The {EnemyAdjective} {Enemy} {Event}",
		"{Event} of the {EnemyAdjective} {Enemy}",
		"{PlaceAction} the {PlaceAdjective} {Place}",
		"{EnemyAction} the {EnemyAdjective} {Enemy}",
		"{ArtifactAction} the {ItemAdjective} {Artifact}",
		"{ArtifactAction} the {ItemAdjective} {Artifact} of {Theme}",
		"{PlaceAction} the {PlaceAdjective} {Place}: {Subtitle}",
		"{EnemyAction} the {EnemyAdjective} {Enemy}: {Subtitle}",
		"{Campaign}: {Codename} at the {PlaceAdjective} {Place}",
		"The {Adjective} {Event} of {Theme}: {Subtitle}",
	],

	/**
	 * All entries are display text. Table order does not encode difficulty.
	 * No fragments require a server name, member name, or another player guild.
	 * The generator may mix serious fantasy with deliberately absurd combinations.
	 */
	NameParts: {
		Adjective: [
			"Grand",
			"Forbidden",
			"Unending",
			"Unthinkable",
			"Catastrophic",
			"Unprecedented",
			"Improvised",
			"Unscheduled",
			"Unnecessary",
			"Inevitable",
			"Accidental",
			"Final",
			"Penultimate",
			"Interminable",
			"Heroic",
			"Questionable",
			"Ill-Advised",
			"Unlicensed",
			"Forgotten",
			"World-Shaking",
			"Starless",
			"Reality-Bending",
			"Unauthorized",
			"Suspicious",
			"Glorious",
			"Disastrous",
			"Mythic",
			"Eternal",
			"Spectacular",
			"Slightly Overdue",
			"Extremely Official",
			"Astral",
			"Unholy",
			"Cosmic",
			"Multiversal",
			"Existential",
		],
		Event: [
			"Reckoning",
			"Expedition",
			"Campaign",
			"Offensive",
			"Crusade",
			"Intervention",
			"Exodus",
			"Evacuation",
			"Reclamation",
			"Restoration",
			"Containment",
			"Quarantine",
			"Invasion",
			"Investigation",
			"Negotiation",
			"Rescue",
			"Trial",
			"Ritual",
			"Assembly",
			"Audit",
			"Inspection",
			"Summit",
			"Standoff",
			"Escalation",
			"Uprising",
			"Convergence",
			"Incident",
			"Debacle",
			"Fiasco",
			"Emergency",
			"Reorganization",
			"Retirement",
			"Demonstration",
			"Procession",
			"Misunderstanding",
			"Last Stand",
		],
		Theme: [
			"Borrowed Time",
			"Unpaid Debts",
			"Misplaced Glory",
			"Unfinished Business",
			"Imminent Regret",
			"Unnecessary Heroism",
			"Questionable Omens",
			"Unscheduled Doom",
			"Eternal Overtime",
			"Deferred Maintenance",
			"Cosmic Paperwork",
			"Administrative Wrath",
			"Divine Incompetence",
			"Accidental Immortality",
			"Premature Apocalypse",
			"Improper Summoning",
			"Forgotten Oaths",
			"Stolen Dawn",
			"Fractured Eternity",
			"Broken Destinies",
			"Astral Dissent",
			"Unclaimed Souls",
			"Suspended Disbelief",
			"Collective Panic",
			"Excessive Ambition",
			"Infinite Consequences",
			"Unauthorized Creation",
			"Pending Oblivion",
			"Temporal Confusion",
			"Universal Disagreement",
			"Residual Evil",
			"Terminal Optimism",
			"Unnatural Silence",
			"Unreasonable Demands",
			"Second Thoughts",
			"Overwhelming Odds",
		],
		Campaign: [
			"Operation",
			"Project",
			"Campaign",
			"Expedition",
			"Crusade",
			"Directive",
			"Protocol",
			"Undertaking",
			"Initiative",
			"Emergency Session",
			"Grand Tour",
			"Last Resort",
			"Contingency",
			"Intervention",
			"Counteroffensive",
			"Final Appeal",
		],
		Codename: [
			"Borrowed Thunder",
			"Broken Halo",
			"Sleeping Mountain",
			"Midnight Ledger",
			"Polite Catastrophe",
			"Second Breakfast",
			"Emergency Horizon",
			"Red Tape",
			"Falling Heaven",
			"Last Candle",
			"Unpaid Overtime",
			"Closed Casket",
			"Black Lantern",
			"Missing Tomorrow",
			"World's End",
			"Infinite Bucket",
			"Quiet Apocalypse",
			"Spare Universe",
			"Final Warning",
			"Stolen Sunrise",
			"Paper Crown",
			"Open Secret",
			"Absolute Nonsense",
			"Empty Throne",
			"Cosmic Housekeeping",
			"Deferred Doom",
			"Heavy Weather",
			"Plan After Last",
			"Reserved Judgment",
			"One More Thing",
		],
		Subtitle: [
			"This Was Not in the Charter",
			"Bring a Larger Banner",
			"No Refunds After Summoning",
			"The Prophecy Was Approximate",
			"Everyone Counts as Reinforcements",
			"Please Keep the Receipt",
			"The Map Ends Here",
			"There Is No Smaller Version",
			"The Gods Have Delegated",
			"A Routine Matter of Existence",
			"The Deadline Is Yesterday",
			"Some Assembly Required",
			"The Previous Guild Declined",
			"An Entirely Voluntary Emergency",
			"The Committee Has Concerns",
			"Victory Pending Inspection",
			"The Stars Are Filing Complaints",
			"The Sun Is Not Included",
			"Do Not Feed the Paradox",
			"The End Is Under Review",
			"Against All Reasonable Advice",
			"Someone Has to Sign for This",
			"The Backup Plan Needs a Backup",
			"No One Mentioned the Tentacles",
			"The Fine Print Has Awakened",
			"It Gets Worse After Midnight",
			"The Universe Is Out of Warranty",
			"A Modest Exercise in Omnipotence",
			"The Last Warning Was a Courtesy",
			"Save the Celebration for Afterwards",
		],

		PlaceAdjective: [
			"Sunken",
			"Shattered",
			"Forbidden",
			"Spectral",
			"Undying",
			"Invisible",
			"Besieged",
			"Star-Forged",
			"World-Spanning",
			"Celestial",
			"Infernal",
			"Unmoored",
			"Impossible",
			"Timeless",
			"Unwritten",
			"Ever-Shifting",
			"Unclaimed",
			"Forgotten",
			"Inverted",
			"Infinite",
			"Last",
			"First",
			"Clockwork",
			"Crystalline",
			"Hollow",
			"Dreaming",
			"Silent",
			"Unfinished",
			"Eternal",
			"Unreasonable",
		],
		Place: [
			"Archive",
			"Vault",
			"Fortress",
			"Citadel",
			"Monastery",
			"Library",
			"Labyrinth",
			"Bastion",
			"Foundry",
			"Bridge",
			"Gate",
			"Spire",
			"Throne",
			"Necropolis",
			"Stronghold",
			"Armory",
			"Academy",
			"Sanctuary",
			"Prison",
			"Harbor",
			"Catacomb",
			"Dungeon",
			"Palace",
			"Cathedral",
			"Planetarium",
			"Engine Room",
			"Gateway",
			"Battlefield",
			"Crossroads",
			"Observatory",
		],
		PlaceAction: [
			"Reach",
			"Explore",
			"Map",
			"Secure",
			"Reclaim",
			"Defend",
			"Fortify",
			"Besiege",
			"Restore",
			"Investigate",
			"Escape",
			"Break into",
			"Retake",
			"Hold",
			"Seal",
			"Protect",
		],

		EnemyAdjective: [
			"Ashen",
			"Ironbound",
			"Undying",
			"Nameless",
			"Exiled",
			"Hollow",
			"Starving",
			"Celestial",
			"Infernal",
			"Astral",
			"Clockwork",
			"Spectral",
			"Titanic",
			"Primordial",
			"Unwritten",
			"All-Seeing",
			"Sun-Eating",
			"World-Breaking",
			"Reality-Hungry",
			"Time-Lost",
			"Oathless",
			"Many-Faced",
			"Dreamless",
			"Uninvited",
			"Self-Appointed",
			"Eternal",
			"Last",
			"Infinite",
			"Unreasonably Persistent",
			"Suspiciously Qualified",
		],
		Enemy: [
			"Legion",
			"Horde",
			"Warband",
			"Order",
			"Cult",
			"Court",
			"Council",
			"Conclave",
			"Brotherhood",
			"Dynasty",
			"Empire",
			"Swarm",
			"Host",
			"Collective",
			"Pantheon",
			"Sovereign",
			"Overlord",
			"Archfiend",
			"Dragon",
			"Lich",
			"Titan",
			"Colossus",
			"Leviathan",
			"World-Eater",
			"Star Devourer",
			"Void Shepherd",
			"Fate Collector",
			"Reality Auditor",
			"Dream Tyrant",
			"Last Witness",
		],
		EnemyAction: [
			"Defeat",
			"Confront",
			"Outwit",
			"Outlast",
			"Repel",
			"Banish",
			"Subdue",
			"Overcome",
			"Drive Back",
			"Stand Against",
			"Survive",
			"Challenge",
			"Negotiate with",
			"Deny Victory to",
			"Take the Measure of",
			"Settle Accounts with",
		],

		ItemAdjective: [
			"Astral",
			"Celestial",
			"Infernal",
			"Primordial",
			"Unstable",
			"Forbidden",
			"Stolen",
			"Fractured",
			"Forgotten",
			"Self-Aware",
			"World-Binding",
			"Star-Forged",
			"Time-Locked",
			"Unwritten",
			"Unfinished",
			"Unbreakable",
			"Bottomless",
			"Infinite",
			"Ever-Burning",
			"All-Seeing",
			"Reality-Warping",
			"Suspiciously Ordinary",
			"Improperly Labeled",
			"Overdue",
			"Unlicensed",
			"Extremely Important",
			"Last",
			"First",
			"Eternal",
			"Proverbial",
		],
		Artifact: [
			"Crown",
			"Scepter",
			"Banner",
			"Charter",
			"Ledger",
			"Seal",
			"Key",
			"Compass",
			"Lantern",
			"Bell",
			"Anvil",
			"Chalice",
			"Tome",
			"Scroll",
			"Mirror",
			"Hourglass",
			"Spindle",
			"Anchor",
			"Loom",
			"Keystone",
			"Heart",
			"Ember",
			"Engine",
			"Map",
			"Contract",
			"Recipe",
			"Bucket",
			"Spoon",
			"Doormat",
			"Paperweight",
		],
		ArtifactAction: [
			"Recover",
			"Secure",
			"Reforge",
			"Restore",
			"Repair",
			"Reassemble",
			"Protect",
			"Seal Away",
			"Return",
			"Safeguard",
			"Uncover",
			"Reclaim",
			"Retrieve",
			"Track Down",
			"Deliver",
			"Authenticate",
		],
	},
};


// Keep IDs stable by retaining the existing opening order.
const QUEST_DEFINITIONS = GK.Quests.map((name, index) => ({
	id: `guild-quest-${index + 1}`,
	name,
}));

// 1. Export: getGuildQuestDefinition
/** Resolve the preview/start cost without mutating shared GK data. */
export function getGuildQuestDefinition(
	id: string,
	guildLevel: number,
): GuildQuestDefinition | undefined {
	const definition = QUEST_DEFINITIONS.find((quest) => quest.id === id);
	if (!definition) return undefined;

	return {
		...definition,
		contribution: getQuestCost(guildLevel),
	};
}

// 2. Export: generateGuildQuestName
export function generateGuildQuestName(random: { nextInt(max: number): number }): string {
	const template = GK.Templates[random.nextInt(GK.Templates.length)]!;
	return template.replace(/\{(\w+)\}/g, (_token, key: string) => {
		if (!Object.hasOwn(GK.NameParts, key)) throw new Error("Unknown quest-name token.");
		const parts = GK.NameParts[key as keyof GuildQuestNameParts];
		return parts[random.nextInt(parts.length)]!;
	});
}

// 3. Export: getQuestCost (renamed/moved from getUpgradeCost)
/** Required contribution points for a quest STARTED at this guild level. */
export function getQuestCost(guildLevel: number): number {
	if (!Number.isSafeInteger(guildLevel) || guildLevel < 1) {
		throw new RangeError("guildLevel must be a positive safe integer.");
	}

	const cost = Math.round(
		(20 + Math.pow(QUEST_COST_GROWTH, Math.max(1, guildLevel / 2))) * 60,
	);
	if (!Number.isFinite(cost) || cost <= 0) {
		throw new RangeError("Quest cost must be positive and finite.");
	}

	return cost;
}
