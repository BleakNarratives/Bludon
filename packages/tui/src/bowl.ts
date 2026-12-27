import { BLACK, mix, parseColor } from './color.ts';
import type { Rgb } from './color.ts';
import { blend } from './motion.ts';
import type { Pixels } from './pixels.ts';
import type { Theme } from './theme.ts';

/** Where the bowl stands. One unit is one point of the logo. */
export interface Pose {
  readonly left: number;
  readonly top: number;
  /** Points of the screen for each unit. */
  readonly scale: number;
  /** 0 shows it from the side, as the logo does. 1 lets the developer look into it. */
  readonly tilt: number;
}

export interface Unit {
  readonly across: number;
  readonly down: number;
}

/** A picture, and the bowl in it. */
export interface Pot {
  readonly colors: Colors;
  readonly pixels: Pixels;
  readonly pose: Pose;
}

/** Two corners. */
export type Area = readonly [from: Unit, to: Unit];

export type Look = 'awake' | 'blinks' | 'laughs' | 'sleeps';

export interface Colors {
  readonly bowl: Rgb;
  readonly broth: Rgb;
  readonly egg: Rgb;
  readonly fire: readonly Rgb[];
  readonly line: Rgb;
  readonly noodle: Rgb;
  readonly onion: Rgb;
  readonly pink: Rgb;
  readonly rim: Rgb;
  readonly sheet: Rgb;
  readonly shade: Rgb;
  readonly steam: Rgb;
  readonly wood: Rgb;
  readonly yolk: Rgb;
}

export const BOWL_WIDTH = 18;
export const HALF = 0.5;
export const MIDDLE = BOWL_WIDTH * HALF;
/** The top of the broth. */
export const SURFACE = 3;
const BODY_TOP = 4;
/** The body gets deeper when the bowl shows its opening. */
const DEPTH = { more: 1.5, usual: 6 } as const;
const BODY = { power: 3, width: 8.3 } as const;
const OPENING = { height: 1.7, inside: 8.3, lip: 0.35 } as const;
const RIM = { thick: 1, thin: 0.55 } as const;
const SHADE = { bottom: 0.3, left: 0.22, right: 0.24, shine: 0.55, wide: 0.13 } as const;

const WHITE = parseColor('#ffffff');
const MIX = { fire: 0.5, line: 0.85, noodle: 0.32, red: 0.55, rim: 0.3, wood: 0.35 } as const;

export function createColors({ colors }: Theme): Colors {
  const { accent, asks, ok, works } = colors;
  const noodle = mix(accent, WHITE, MIX.noodle);
  return {
    bowl: asks,
    broth: mix(works, parseColor('#7a4312'), HALF),
    egg: parseColor('#fff8ec'),
    fire: [asks, mix(asks, works, MIX.fire), works, mix(works, WHITE, MIX.fire)],
    line: mix(asks, BLACK, MIX.line),
    noodle,
    onion: ok,
    pink: parseColor('#ff7fa5'),
    rim: mix(asks, WHITE, MIX.rim),
    shade: mix(noodle, parseColor('#78501e'), MIX.wood),
    sheet: parseColor('#2f6048'),
    steam: mix(accent, WHITE, HALF),
    wood: parseColor('#6b4427'),
    yolk: parseColor('#ffab2e'),
  };
}

/** Calls `paint` for each point of a part of the bowl, with its place in units. */
export function forEachPoint(
  { pixels, pose: { left, scale, top } }: Pick<Pot, 'pixels' | 'pose'>,
  [from, to]: Area,
  paint: (unit: Unit, set: (color: Rgb, opacity?: number) => void) => void,
): void {
  const bottom = Math.ceil(top + to.down * scale);
  const right = Math.ceil(left + to.across * scale);
  for (let row = Math.floor(top + from.down * scale); row < bottom; row += 1) {
    for (let column = Math.floor(left + from.across * scale); column < right; column += 1) {
      const unit = {
        across: (column + HALF - left) / scale,
        down: (row + HALF - top) / scale,
      };
      paint(unit, (color, opacity) => {
        pixels.set([column, row], color, opacity);
      });
    }
  }
}

/** Under 1 inside of an ellipse. */
export function reach(unit: Unit, middle: Unit, size: Unit): number {
  return Math.hypot(
    (unit.across - middle.across) / size.across,
    (unit.down - middle.down) / size.down,
  );
}

export function openingHeight({ tilt }: Pose): number {
  return OPENING.height * tilt;
}

/** The edge of the opening that is near, or far with a minus. */
function curve(across: number, pose: Pose): number {
  const side = Math.min(1, Math.abs(across - MIDDLE) / MIDDLE);
  return openingHeight(pose) * Math.sqrt(1 - side * side);
}

/** The inside of the bowl, with as much broth as it has. */
export function paintInside(pot: Pot, broth: number): void {
  const { colors, pose } = pot;
  const height = openingHeight(pose);
  if (height < OPENING.lip) {
    return;
  }
  const middle = { across: MIDDLE, down: SURFACE };
  const inside = { across: OPENING.inside, down: Math.max(OPENING.lip, height - OPENING.lip) };
  const dark = mix(colors.bowl, BLACK, MIX.fire);
  const area = [
    { across: 0, down: SURFACE - height },
    { across: BOWL_WIDTH, down: SURFACE + height },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    if (reach(unit, middle, { across: MIDDLE, down: height }) < 1) {
      const far = reach(unit, middle, inside);
      if (far >= 1) {
        set(colors.rim);
      } else {
        set(broth > 0 && far < blend(HALF, 1, broth) ? colors.broth : dark);
      }
    }
  });
}

/** The body and the near edge. They stand before all that is in the bowl. */
export function paintBody(pot: Pot): void {
  const { colors, pose } = pot;
  const depth = DEPTH.usual + DEPTH.more * pose.tilt;
  const rim = blend(RIM.thick, RIM.thin, pose.tilt);
  const area = [
    { across: 0, down: SURFACE - 1 },
    { across: BOWL_WIDTH, down: BODY_TOP + depth },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    const edge = SURFACE + curve(unit.across, pose);
    const side = unit.across - MIDDLE;
    if (Math.abs(unit.down - edge) < rim && Math.abs(side) < MIDDLE) {
      set(colors.rim);
      return;
    }
    const down = Math.max(0, (unit.down - BODY_TOP) / depth);
    const width = BODY.width * Math.max(0, 1 - down ** BODY.power) ** (1 / BODY.power);
    if (unit.down > edge && Math.abs(side) < width) {
      set(shadeBody(colors.bowl, { down, side: side / BODY.width, strength: pose.tilt }));
    }
  });
}

/** The logo is flat. A larger bowl is round. */
function shadeBody(
  color: Rgb,
  { down, side, strength }: Record<'down' | 'side' | 'strength', number>,
): Rgb {
  const dark = (SHADE.right * Math.max(0, side) + SHADE.bottom * down * down) * strength;
  const isShine = Math.abs(side + SHADE.shine + down * SHADE.wide) < SHADE.wide * HALF;
  const shaded = mix(color, BLACK, dark);
  return isShine && down < HALF ? mix(shaded, WHITE, SHADE.left * strength) : shaded;
}

const EYES = { left: 5.5, right: 12.5 } as const;
const EYE = { down: 5, height: 1.05, lash: 0.24, open: 0.6, wide: 1.25 } as const;
const EYE_SIZE: Unit = { across: EYE.open, down: EYE.height };
/** How much a closed eye bends. */
const BEND = 0.7;
const MOUTH = { down: 7.4, height: 1.1, line: 0.42, small: 0.9, width: 1.9 } as const;
const CHEEK = { down: 6.7, height: 0.6, side: 5.6, strength: 0.5, width: 1.1 } as const;
/** The near edge hangs lower when the bowl is open, so the face goes down too. */
const FACE_DOWN = 1.6;

export function paintFace(pot: Pot, look: Look): void {
  const { colors, pose } = pot;
  const area = [
    { across: 1, down: EYE.down - 1 },
    { across: BOWL_WIDTH - 1, down: BODY_TOP + DEPTH.usual + DEPTH.more },
  ] as const;
  forEachPoint(pot, area, (unit, set) => {
    const face = { across: unit.across, down: unit.down - FACE_DOWN * pose.tilt };
    if (Object.values(EYES).some((across) => isEye(face, across, look)) || isMouth(face, look)) {
      set(colors.line);
    } else if (look === 'laughs' && isCheek(face)) {
      set(colors.pink, CHEEK.strength);
    }
  });
}

function isEye({ across, down }: Unit, middle: number, look: Look): boolean {
  const side = Math.abs(across - middle);
  if (look === 'awake') {
    return reach({ across, down }, { across: middle, down: EYE.down }, EYE_SIZE) < 1;
  }
  // Closed eyes hang down, and laughing ones go up.
  const way = side / EYE.wide;
  const bend = way * way * BEND * (look === 'laughs' ? 1 : -1);
  return side < EYE.wide && Math.abs(down - EYE.down - bend) < EYE.lash;
}

function isMouth({ across, down }: Unit, look: Look): boolean {
  const side = Math.abs(across - MIDDLE);
  if (look === 'sleeps') {
    return side < MOUTH.small && Math.abs(down - MOUTH.down - HALF) < MOUTH.line * HALF;
  }
  const way = side / MOUTH.width;
  const low = MOUTH.down + MOUTH.height * (1 - way * way);
  return look === 'laughs'
    ? side < MOUTH.width && down > MOUTH.down - MOUTH.line && down < low + MOUTH.line
    : side < MOUTH.width && Math.abs(down - low) < MOUTH.line;
}

function isCheek(unit: Unit): boolean {
  const side = Math.abs(unit.across - MIDDLE);
  const size = { across: CHEEK.width, down: CHEEK.height };
  return (
    reach({ across: side, down: unit.down }, { across: CHEEK.side, down: CHEEK.down }, size) < 1
  );
}
