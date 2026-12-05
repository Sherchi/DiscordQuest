// Alea/Mash algorithm by Johannes Baagoe (2010), as used in Progress Quest Web.
// Adapted to instance-local state. Keep the accompanying upstream license.
import type { RandomState } from "./CharacterState";

export function createRandom(seed: string, savedState?: RandomState) {
  const mash = createMash();
  let s0 = mash(" ");
  let s1 = mash(" ");
  let s2 = mash(" ");
  let carry = 1;

  s0 -= mash(seed);
  if (s0 < 0) s0 += 1;
  s1 -= mash(seed);
  if (s1 < 0) s1 += 1;
  s2 -= mash(seed);
  if (s2 < 0) s2 += 1;

  if (savedState) [s0, s1, s2, carry] = savedState;

  return {
    /** Like the original Random(n): returns an integer from 0 through n - 1. */
    nextInt(max: number): number {
      if (!Number.isSafeInteger(max) || max <= 0) {
        throw new RangeError("max must be a positive safe integer");
      }
      const t = 2091639 * s0 + carry * 2.3283064365386963e-10;
      s0 = s1;
      s1 = s2;
      carry = t | 0;
      s2 = t - carry;
      return Math.floor(s2 * 0x100000000) % max;
    },

    getState(): RandomState {
      return [s0, s1, s2, carry];
    },

    setState(state: RandomState): void {
      [s0, s1, s2, carry] = state;
    },
  };
}

function createMash() {
  let n = 0xefc8249d;
  return (data: string): number => {
    for (let i = 0; i < data.length; i++) {
      n += data.charCodeAt(i);
      let h = 0.02519603282416938 * n;
      n = h >>> 0;
      h -= n;
      h *= n;
      n = h >>> 0;
      h -= n;
      n += h * 0x100000000;
    }
    return (n >>> 0) * 2.3283064365386963e-10;
  };
}
