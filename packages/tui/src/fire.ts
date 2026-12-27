import { BOWL_WIDTH, forEachPoint, HALF } from './bowl.ts';
import type { Pot } from './bowl.ts';

/** Under the bowl, in its units. */
const GROUND = 16;
const FLAMES = { height: 6.2, left: 2.5, right: 15.5 } as const;
const COOL = { chance: 0.55, step: 0.22, wind: 3 } as const;
const HOT = 0.12;
/** The heat of the wood is not the same everywhere. */
const FLICKER = 0.24;
/** Points at the edge of a flame let the ground through. */
const DENSE = 2;

/** Each point takes its heat from the one below it, and loses a little on the way. */
export class Fire {
  #heat: readonly (readonly number[])[] = [];

  /** `strength` goes from 0 to 1. */
  public tick(scale: number, strength: number): void {
    const width = Math.round((FLAMES.right - FLAMES.left) * scale);
    const height = Math.round(FLAMES.height * scale);
    const source = Array.from({ length: width }, (...[, column]) => {
      const side = Math.abs(column / (width - 1) - HALF) / HALF;
      return strength * (1 - side ** COOL.wind * COOL.chance) * (1 - Math.random() * FLICKER);
    });
    const loss = COOL.step / Math.max(1, scale);
    const before = this.#heat;
    this.#heat = Array.from({ length: height }, (...[, row]) =>
      row === 0
        ? source
        : source.map((...[, column]) => {
            const wind = Math.floor(Math.random() * COOL.wind) - 1;
            const below = before[row - 1]?.[column + wind] ?? 0;
            return Math.max(0, below - (Math.random() < COOL.chance ? loss : 0));
          }),
    );
  }

  public paint({ colors, pixels, pose: { left, scale, top } }: Pot): void {
    for (const [row, line] of this.#heat.entries()) {
      for (const [column, heat] of line.entries()) {
        const color =
          colors.fire[Math.min(colors.fire.length - 1, Math.floor(heat * colors.fire.length))];
        if (heat > HOT && color !== undefined) {
          const across = left + FLAMES.left * scale + column;
          pixels.set([across, top + GROUND * scale - row], color, Math.min(1, heat * DENSE));
        }
      }
    }
  }
}

/** Where the wood ends. */
export const WOOD_END = 18;
const WOOD = { height: 1.1, lean: 0.13, left: 3, length: 12 } as const;

/** Two pieces of wood wait for the fire. */
export function paintWood(pot: Pot, strength: number): void {
  const area = [
    { across: 0, down: GROUND - 1 },
    { across: BOWL_WIDTH, down: WOOD_END },
  ] as const;
  forEachPoint(pot, area, ({ across, down }, set) => {
    for (const lean of [WOOD.lean, -WOOD.lean]) {
      const from = WOOD.left;
      const middle = GROUND + HALF + (across - from - WOOD.length * HALF) * lean;
      if (
        across > from &&
        across < from + WOOD.length &&
        Math.abs(down - middle) < WOOD.height * HALF
      ) {
        set(pot.colors.wood, strength);
      }
    }
  });
}

const PUFFS = {
  count: 7,
  high: 9,
  side: 2,
  size: 1.3,
  strength: 0.2,
  sway: 0.9,
  time: 3.2,
  wide: 5.3,
} as const;

/** Soft clouds over the bowl. */
export function paintSteam(pot: Pot, now: number, strength: number): void {
  if (strength <= 0) {
    return;
  }
  for (let index = 0; index < PUFFS.count; index += 1) {
    const age = (now / PUFFS.time + index / PUFFS.count) % 1;
    const middle = {
      across:
        PUFFS.side +
        ((index * PUFFS.wide) % (BOWL_WIDTH - PUFFS.side - PUFFS.side)) +
        PUFFS.sway * Math.sin(now + index),
      down: -age * PUFFS.high,
    };
    const size = PUFFS.size * (HALF + age);
    const area = [
      { across: middle.across - size, down: middle.down - size },
      { across: middle.across + size, down: middle.down + size },
    ] as const;
    forEachPoint(pot, area, (unit, set) => {
      const far = Math.hypot(unit.across - middle.across, unit.down - middle.down) / size;
      if (far < 1) {
        set(
          pot.colors.steam,
          strength * PUFFS.strength * (1 - far * far) * Math.sin(age * Math.PI),
        );
      }
    });
  }
}
