

export class GameError extends Error {
	readonly code: GameErrorCode;

	constructor(
		code: GameErrorCode,
		message: string,
		options?: ErrorOptions,
	) {
		super(message, options);
		this.name = "GameError";
		this.code = code;
	}
}

export class InvalidSaveError extends GameError {
	constructor(message: string, options?: ErrorOptions) {
		super("CORRUPT_SAVE", message, options);
		this.name = "InvalidSaveError";
	}
}

export type GameErrorCode = "INVALID_OPTION" | 
"CHARACTER_EXISTS" | 
"FORBIDDEN" | 
"UPGRADE_LOCKED" | 
"INSUFFICIENT_CONTRIBUTION" | 
"UPDATING" | 
"CORRUPT_SAVE"