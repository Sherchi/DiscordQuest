

const ROMAN_VALUES: readonly (readonly [number, string])[] = [
	[10000, "T"], [9000, "MT"], [5000, "A"], [4000, "MA"], [1000, "M"],
	[900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
	[50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function toRoman(value: number): string {
	if (value === 0) return "N";
	let result = value < 0 ? "-" : "";
	value = Math.abs(value);
	for (const [amount, symbol] of ROMAN_VALUES) {
		while (value >= amount) {
			result += symbol;
			value -= amount;
		}
	}
	return result;
}

export function fromRoman(value: string): number {
	let remaining = value.toUpperCase();
	let result = 0;
	for (const [amount, symbol] of ROMAN_VALUES) {
		while (remaining.startsWith(symbol)) {
			result += amount;
			remaining = remaining.slice(symbol.length);
		}
	}
	return result;
}

export function roughTime(seconds: number): string {
	if (seconds < 120) return `${Math.floor(seconds)} seconds`;
	if (seconds < 7200) return `${Math.floor(seconds / 60)} minutes`;
	if (seconds < 172800) return `${Math.floor(seconds / 3600)} hours`;
	if (seconds < 5184000) return `${Math.floor(seconds / 86400)} days`;
	if (seconds < 62208000) return `${Math.floor(seconds / 2592000)} months`;
	return `${Math.floor(seconds / 31104000)} years`;
}
