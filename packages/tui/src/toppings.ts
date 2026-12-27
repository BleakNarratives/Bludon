import { forEachPoint, HALF, MIDDLE, openingHeight, reach, SURFACE } from './bowl.ts';
import type { Colors, Pose, Pot, Unit } from './bowl.ts';
import { ease, fall, part } from './motion.ts';

const EVEN = 2;
/** A stream or a noodle is never wider than this on each side. */
const SIDE = 2;
const SPLASH = { count: 7, high: 9, pull: 13, size: 0.3, time: 0.55, wide: 20 } as const;
const POUR = { sway: 0.25, time: 1.3, turn: 7, wave: 1.1, width: 0.55 } as const;

/** How full the bowl is. */
export function fillOf(seconds: number | undefined): number {
  return seconds === undefined ? 0 : ease(part(seconds, POUR.sway, POUR.time));
}

/** The broth comes from above in one stream. */
export function paintPour(pot: Pot, seconds: number | undefined): void {
  if (seconds === undefined || seconds > POUR.time + POUR.sway) {
    return;
  }
  const { colors, pose } = pot;
  const high = -pose.top / pose.scale;
  const head = high + (SURFACE - high) * part(seconds, 0, POUR.sway);
  const tail = high + (SURFACE - high) * part(seconds, POUR.time, POUR.sway);
  const area = [
    { across: MIDDLE - SIDE, down: tail },
    { across: MIDDLE + SIDE, down: head },
  ] as const;
  forEachPoint(pot, area, ({ across, down }, set) => {
    const middle = MIDDLE + POUR.sway * Math.sin(down * POUR.wave - seconds * POUR.turn);
    const side = Math.abs(across - middle);
    if (side < POUR.width) {
      set(side < POUR.width * HALF ? (colors.fire[1] ?? colors.broth) : colors.broth);
    }
  });
  if (seconds > POUR.sway) {
    paintSplash(pot, { across: MIDDLE, down: SURFACE }, seconds % SPLASH.time);
  }
}

/** Drops that jump up where something lands. */
function paintSplash(pot: Pot, place: Unit, seconds: number): void {
  if (seconds < 0 || seconds > SPLASH.time) {
    return;
  }
  for (let index = 0; index < SPLASH.count; index += 1) {
    const side = index / (SPLASH.count - 1) - HALF;
    const speed = SPLASH.high * (1 - Math.abs(side));
    const drop = {
      across: place.across + side * SPLASH.wide * seconds,
      down: place.down - speed * seconds + SPLASH.pull * seconds * seconds,
    };
    paintRound(pot, { middle: drop, size: SPLASH.size }, () => pot.colors.broth);
  }
}

interface Round {
  readonly middle: Unit;
  readonly size: number;
}

function paintRound(
  pot: Pot,
  { middle, size }: Round,
  colorAt: (unit: Unit, far: number) => Colors['bowl'] | undefined,
): void {
  const area = [
    { across: middle.across - size, down: middle.down - size },
    { across: middle.across + size, down: middle.down + size },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    const far = reach(unit, middle, { across: size, down: size });
    const color = far < 1 ? colorAt(unit, far) : undefined;
    if (color !== undefined) {
      set(color);
    }
  });
}

const STRANDS = {
  apart: 0.11,
  count: 12,
  drop: 0.5,
  high: 5,
  thick: 0.34,
  turn: 2,
  wave: 1.7,
} as const;
const HILL = { height: 2.6, low: 0.75, wide: 7.6 } as const;
/** The noodles lie in rolls next to each other. */
const ROLLS: readonly Unit[] = [
  { across: 5.2, down: 3.2 },
  { across: 12.6, down: 3.4 },
  { across: 9, down: 4.4 },
];
const ROLL = { dark: 0.3, flat: 1.25, slow: 0.05, width: 0.85 } as const;

function hillOf(seconds: number | undefined): number {
  const last = STRANDS.apart * STRANDS.count;
  return seconds === undefined ? 0 : ease(part(seconds, STRANDS.drop, last));
}

/** The noodles in the bowl, and those that still fall. */
export function paintNoodles(pot: Pot, seconds: number | undefined, now: number): void {
  if (seconds === undefined) {
    return;
  }
  const { colors, pose } = pot;
  const amount = hillOf(seconds);
  const low = SURFACE + openingHeight(pose) * HILL.low;
  const area = [
    { across: MIDDLE - HILL.wide, down: SURFACE - HILL.height - 1 },
    { across: MIDDLE + HILL.wide, down: low },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    const side = (unit.across - MIDDLE) / HILL.wide;
    const round = Math.sqrt(Math.max(0, 1 - side * side));
    const top = SURFACE - HILL.height * round * amount;
    const bottom = SURFACE + (low - SURFACE) * round * amount;
    if (amount > 0 && unit.down > top && unit.down < bottom) {
      set(isShade(unit, now) ? colors.shade : colors.noodle);
    }
  });
  for (let index = 0; index < STRANDS.count; index += 1) {
    paintStrand(pot, index, seconds - index * STRANDS.apart);
  }
}

/** The dark lines between the noodles run around the nearest roll, and they move a little. */
function isShade(unit: Unit, now: number): boolean {
  const far = ROLLS.map(({ across, down }) =>
    Math.hypot((unit.across - across) / ROLL.flat, unit.down - down),
  );
  const line = Math.min(...far) / ROLL.width + Math.sin(now) * ROLL.slow;
  return line - Math.floor(line) < ROLL.dark;
}

function paintStrand(pot: Pot, index: number, seconds: number): void {
  if (seconds < 0 || seconds > STRANDS.drop) {
    return;
  }
  const { colors, pose } = pot;
  const high = -pose.top / pose.scale - STRANDS.high;
  const way = seconds / STRANDS.drop;
  const head = high + (SURFACE + STRANDS.high - high) * way * way;
  // The next ones land left and right of the middle in turn.
  const middle = MIDDLE + Math.sin(index * STRANDS.turn) * (HILL.wide - SIDE);
  const area = [
    { across: middle - SIDE, down: head - STRANDS.high },
    { across: middle + SIDE, down: Math.min(SURFACE, head) },
  ] as const;
  forEachPoint(pot, area, ({ across, down }, set) => {
    const bend = middle + Math.sin(down * STRANDS.wave + index);
    if (Math.abs(across - bend) < STRANDS.thick) {
      set(index < STRANDS.count * HALF ? colors.noodle : colors.shade);
    }
  });
}

const LANDING = 0.8;
/** So far over the screen, nothing shows. */
const ABOVE = 5;
/** The part of the way after which a thing touches the noodles. */
const TOUCH = 0.7;

interface Topping {
  readonly middle: Unit;
  readonly size: number;
  /** Seconds after the first one. */
  readonly start: number;
}

const EGG: Topping = { middle: { across: 12.4, down: 0.9 }, size: 2.3, start: 0 };
const YOLK = { left: 0.3, size: 0.5 } as const;
const CAKE: Topping = { middle: { across: 5.7, down: 0.9 }, size: 1.9, start: 0.7 };
const FULL_TURN = Math.PI + Math.PI;
const SPIRAL = { edge: 0.82, turns: 7.5, width: 0.5 } as const;
const SHEET = { height: 5, lean: 0.12, left: 13.6, low: 1.8, start: 0.3, width: 2.9 } as const;
/** A thing that is smaller than a point would not show. */
const HALF_POINT = 0.6;
const ONIONS = {
  apart: 0.09,
  count: 11,
  hole: 0.42,
  row: 1,
  size: 0.62,
  small: 2,
  spread: 1,
  start: 1.1,
} as const;
const SPICE = { apart: 0.05, count: 14, row: 1.6, size: 0.32, spread: 4, start: 0 } as const;

/** Where a thing is now that falls to its place. */
function placeOf({ middle, start }: Topping, seconds: number, { scale, top }: Pose): Unit {
  const way = top / scale + middle.down + ABOVE;
  return {
    across: middle.across,
    down: middle.down - way * fall(part(seconds, start, LANDING)),
  };
}

export function paintEgg(pot: Pot, seconds: number | undefined): void {
  if (seconds === undefined) {
    return;
  }
  const { colors, pose } = pot;
  const middle = placeOf(EGG, seconds, pose);
  // The small things go away when the bowl becomes the logo.
  const size = EGG.size * pose.tilt;
  paintRound(pot, { middle, size }, (unit) => {
    const yolk = { across: middle.across - YOLK.left, down: middle.down };
    const yolkSize = { across: size * YOLK.size, down: size * YOLK.size };
    return reach(unit, yolk, yolkSize) < 1 ? colors.yolk : colors.egg;
  });
  paintSplash(pot, EGG.middle, seconds - LANDING * TOUCH);
}

/** The seaweed stands behind the noodles. */
export function paintSheet(pot: Pot, seconds: number | undefined): void {
  if (seconds === undefined) {
    return;
  }
  const { colors, pose } = pot;
  const middle = { across: SHEET.left, down: SHEET.low };
  const { down } = placeOf({ middle, size: 0, start: SHEET.start }, seconds, pose);
  const area = [
    { across: SHEET.left - 1, down: down - SHEET.height * pose.tilt },
    { across: SHEET.left + SHEET.width + 1, down },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    const left = SHEET.left + (down - unit.down) * SHEET.lean;
    if (unit.across > left && unit.across < left + SHEET.width) {
      set(colors.sheet);
    }
  });
}

/** The fish cake with its pink spiral. */
export function paintCake(pot: Pot, seconds: number | undefined): void {
  if (seconds === undefined) {
    return;
  }
  const { colors, pose } = pot;
  const middle = placeOf(CAKE, seconds, pose);
  paintRound(pot, { middle, size: CAKE.size * pose.tilt }, (unit, far) => {
    const angle = Math.atan2(unit.down - middle.down, unit.across - middle.across);
    const turn = (far * SPIRAL.turns + angle) / FULL_TURN;
    const isPink = far < SPIRAL.edge && turn - Math.floor(turn) < SPIRAL.width;
    return isPink ? colors.pink : colors.egg;
  });
}

export function paintOnions(pot: Pot, seconds: number | undefined): void {
  const { colors, pose } = pot;
  scatter(pot, seconds, {
    ...ONIONS,
    colorAt: (far) =>
      far < ONIONS.hole && pose.scale > ONIONS.small ? colors.noodle : colors.onion,
  });
}

/** Red flakes over all the rest. */
export function paintSpice(pot: Pot, seconds: number | undefined): void {
  const [red] = pot.colors.fire;
  scatter(pot, seconds, { ...SPICE, colorAt: () => red });
}

interface Things extends Record<'apart' | 'count' | 'row' | 'size' | 'spread' | 'start', number> {
  readonly colorAt: (far: number) => Colors['bowl'] | undefined;
}

/** Many small things that fall next to each other, all over the noodles. */
function scatter(pot: Pot, seconds: number | undefined, things: Things): void {
  if (seconds === undefined) {
    return;
  }
  const { pose } = pot;
  for (let index = 0; index < things.count; index += 1) {
    const side = Math.sin(index * index + things.spread);
    const place: Topping = {
      middle: {
        across: MIDDLE + side * (HILL.wide - SIDE),
        down:
          SURFACE -
          HILL.height * (1 - Math.abs(side) * HALF) +
          (index % EVEN === 0 ? things.row : 0),
      },
      size: things.size,
      start: things.start + index * things.apart,
    };
    if (seconds > place.start) {
      const round = {
        middle: placeOf(place, seconds, pose),
        size: Math.max(things.size, HALF_POINT / pose.scale),
      };
      paintRound(pot, round, (...[, far]) => things.colorAt(far));
    }
  }
}
