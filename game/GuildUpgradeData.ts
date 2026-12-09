/** Initial projects retain the existing provisional 100-point target per rank. */
export const GUILD_UPGRADES = [
	{ id: "workshop", name: "Guild Workshop", target: 100 },
	{ id: "tavern", name: "Questionable Tavern", target: 100 },
] as const;

export function getGuildUpgradeDefinition(id: string) {
	return GUILD_UPGRADES.find((upgrade) => upgrade.id === id);
}
