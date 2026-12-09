export interface ProgressSummary {
	progress: number;
	remaining: number;
	percent: number;
	completed: boolean;
}

export interface ProgressUpdate extends ProgressSummary {
	overflow: number;
}

// 1. Export: getProgressSummary
/** Read-only metrics for a work bar with a positive finite target. */
export function getProgressSummary(progress: number, target: number): ProgressSummary {
	if (!Number.isFinite(target) || target <= 0) {
		throw new RangeError("target must be positive and finite.");
	}
	if (!Number.isFinite(progress) || progress < 0 || progress > target) {
		throw new RangeError("progress must be between zero and target.");
	}

	return {
		progress,
		remaining: target - progress,
		percent: (progress / target) * 100,
		completed: progress === target,
	};
}

// 2. Export: advanceProgress
/** Pure arithmetic: the caller applies state changes and completion effects. */
export function advanceProgress(
	progress: number,
	target: number,
	amount: number,
): ProgressUpdate {
	getProgressSummary(progress, target);

	if (!Number.isFinite(amount) || amount < 0) {
		throw new RangeError("amount must be non-negative and finite.");
	}

	const total = progress + amount;
	if (!Number.isFinite(total)) {
		throw new RangeError("Resulting progress must be finite.");
	}

	return {
		...getProgressSummary(Math.min(total, target), target),
		overflow: Math.max(0, total - target),
	};
}
