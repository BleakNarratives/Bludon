/** How far something is on its way, from 0 to 1. */
export function part(seconds: number, start: number, length: number): number {
  return Math.max(0, Math.min(1, (seconds - start) / length));
}

const SMOOTH = { cube: 2, square: 3 } as const;

/** Starts and ends slowly. */
export function ease(amount: number): number {
  return amount * amount * (SMOOTH.square - SMOOTH.cube * amount);
}

/** Between two numbers. */
export function blend(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** The part of the time until the ground, and how high it jumps after that. */
const BOUNCE = { height: 0.09, lands: 0.7, tops: 4 } as const;

/** How high something still is that falls and jumps once: 1 at the start, and 0 at rest. */
export function fall(amount: number): number {
  if (amount < BOUNCE.lands) {
    const way = amount / BOUNCE.lands;
    return 1 - way * way;
  }
  const jump = (amount - BOUNCE.lands) / (1 - BOUNCE.lands);
  return BOUNCE.height * BOUNCE.tops * jump * (1 - jump);
}
