export function levelUpTime(level: number): number {
  return Math.round((20 + Math.pow(1.1, level)) * 60);
}