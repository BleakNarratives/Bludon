import { Renderable } from "@opentui/core";
import type { OptimizedBuffer, RenderContext } from "@opentui/core";

import { mix, parseColor, toRgba } from "./color.ts";
import type { Rgb } from "./color.ts";
import { drawSpan } from "./text.ts";
import type { Point } from "./text.ts";
import type { Theme } from "./theme.ts";

export type Feeling = "asks" | "calm" | "happy" | "laughs" | "sad" | "sleeps" | "works";

export const FACE_WIDTH = 18;
/** One row for the steam, one to hop, and five for the bowl. */
export const FACE_HEIGHT = 7;

// Two points in each cell. N and n are noodles, G is an onion, R is the rim and B is the bowl.
const BOWL = [
  "...NNNnNNNGNnNN...",
  "..NNGNnNNnGNnNNN..",
  "RRRRRRRRRRRRRRRRRR",
  "RRRRRRRRRRRRRRRRRR",
  ".BBBBBBBBBBBBBBBB.",
  ".BBBBBBBBBBBBBBBB.",
  ".BBBBBBBBBBBBBBBB.",
  ".BBBBBBBBBBBBBBBB.",
  "..BBBBBBBBBBBBBB..",
  "....BBBBBBBBBB....",
] as const;
/** The points in one cell, one over the other. */
const POINTS = 2;
/** The first line of the face. */
const FACE_LINE = 4;

// E is a line of the face, T the tongue, C a red cheek and W a tear.
const SMALL_MOUTH = "........EE........";
const CHEEKS = "...C..........C...";
const MOUTHS = {
  asks: ["", SMALL_MOUTH],
  calm: ["", ".......E..E.......", SMALL_MOUTH],
  happy: [CHEEKS, "......E....E......", ".......EEEE......."],
  laughs: [CHEEKS, "......EEEEEE......", ".......ETTE......."],
  sad: ["", ".......EEEE.......", "......E....E......"],
  sleeps: ["", "", SMALL_MOUTH],
  works: ["", SMALL_MOUTH, SMALL_MOUTH],
} as const satisfies Record<Feeling, readonly string[]>;
const CHEWING = ["", ".......EEEE......."] as const;
/** The mouth starts two lines below the top of the eyes. */
const MOUTH_LINE = FACE_LINE + POINTS;

const OPEN_EYES = [".E.", ".E."] as const;
const CLOSED_EYES = ["", ".E."] as const;
const EYES: Partial<Record<Feeling, readonly string[]>> = {
  laughs: [".E.", "E.E"],
  sleeps: ["", "EEE"],
};
const LEFT_EYE = 4;
const RIGHT_EYE = 11;

const BLINK_TICKS = 41;
const CHEW_TICKS = 8;
const TEAR = { point: "....W", seen: 4, ticks: 9 } as const;
const HOP_TICKS = 4;

/** How far the eyes look, and how far away a place must be. */
const LOOK = { below: 2, far: 24, middle: 8.5, near: 4, wide: 2 } as const;
const HALF = 0.5;

const AIR_STRENGTH = 0.6;
const AIR = {
  askTicks: 16,
  sleep: ["             z", " z", " Z"],
  sleepTicks: 6,
  steam: "     ~   ~   ~",
  steamTicks: 10,
} as const;

const SMALL_FACES = {
  asks: "(•o•)?",
  calm: "(•‿•)",
  happy: "(•‿•)",
  laughs: "(^‿^)",
  sad: "(;_;)",
  sleeps: "(-_-)z",
  works: "(•~•)",
} as const satisfies Record<Feeling, string>;

/** The same face in one line, for when the bowl is out of view. */
export function drawSmallFace(feeling: Feeling, now: number): string {
  if (feeling === "works" && isFirstHalf(now, CHEW_TICKS)) {
    return "(•o•)";
  }
  return isBlinking(now) && feeling !== "sad" ? "(-‿-)" : SMALL_FACES[feeling];
}

function isBlinking(now: number): boolean {
  return now % BLINK_TICKS === BLINK_TICKS - 1;
}

function isFirstHalf(now: number, ticks: number): boolean {
  return now % ticks < ticks * HALF;
}

/** The logo: a bowl of noodles with a face. Its eyes follow a place on the screen. */
export class Face extends Renderable {
  #theme: Theme;
  #feeling: Feeling = "calm";
  #now = 0;
  #target: Point | undefined;
  #shown = "";

  public constructor(context: RenderContext, theme: Theme) {
    super(context, { flexShrink: 0, height: FACE_HEIGHT, width: FACE_WIDTH });
    this.#theme = theme;
  }

  get #isHopping(): boolean {
    return this.#feeling === "laughs" && isFirstHalf(this.#now, HOP_TICKS);
  }

  public tick(feeling: Feeling, now: number, target: Point | undefined): void {
    this.#feeling = feeling;
    this.#now = now;
    this.#target = target;
    const next = [...this.#draw(), this.#drawAir(), this.#isHopping].join("\n");
    if (next !== this.#shown) {
      this.#shown = next;
      this.requestRender();
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const lines = this.#draw();
    const colors = createColors(this.#theme);
    const top = this.screenY + 1 + (this.#isHopping ? 0 : 1);
    for (let line = 0; line < lines.length; line += POINTS) {
      const [upper = "", lower = ""] = lines.slice(line, line + POINTS);
      for (let column = 0; column < FACE_WIDTH; column += 1) {
        const cell = drawCell(colors.get(upper.charAt(column)), colors.get(lower.charAt(column)));
        if (cell !== undefined) {
          const { char, front, ground } = cell;
          const row = top + line / POINTS;
          buffer.setCellWithAlphaBlending(this.screenX + column, row, char, front, ground);
        }
      }
    }
    const ink = toRgba(this.#theme.colors.ink, AIR_STRENGTH);
    drawSpan(buffer, { column: this.screenX, row: top - 1 }, { color: ink, text: this.#drawAir() });
  }

  /** What is in the air over the bowl. */
  #drawAir(): string {
    if (this.#feeling === "asks") {
      return isFirstHalf(this.#now, AIR.askTicks) ? "        ?" : "";
    }
    if (this.#feeling === "sleeps") {
      const count = Math.floor(this.#now / AIR.sleepTicks) % (AIR.sleep.length + 1);
      return AIR.sleep.slice(0, count).join("");
    }
    if (this.#feeling === "works") {
      return isFirstHalf(this.#now, AIR.steamTicks) ? AIR.steam : ` ${AIR.steam}`;
    }
    return "";
  }

  #draw(): readonly string[] {
    const lines: string[] = [...BOWL];
    const { across, down } = this.#findEyes();
    const eyes = isBlinking(this.#now) ? CLOSED_EYES : OPEN_EYES;
    for (const [index, eye] of (EYES[this.#feeling] ?? eyes).entries()) {
      const isMoving = EYES[this.#feeling] === undefined;
      const line = FACE_LINE + index + (isMoving ? down : 0);
      put(lines, line, eye.padStart(eye.length + LEFT_EYE + (isMoving ? across : 0), "."));
      put(lines, line, eye.padStart(eye.length + RIGHT_EYE + (isMoving ? across : 0), "."));
    }
    const isChewing = this.#feeling === "works" && !isFirstHalf(this.#now, CHEW_TICKS);
    for (const [index, mouth] of (isChewing ? CHEWING : MOUTHS[this.#feeling]).entries()) {
      put(lines, MOUTH_LINE + index, mouth);
    }
    const drop = Math.floor(this.#now * HALF) % TEAR.ticks;
    if (this.#feeling === "sad" && drop < TEAR.seen) {
      put(lines, FACE_LINE + 1 + drop, TEAR.point);
    }
    return lines;
  }

  #findEyes(): { readonly across: number; readonly down: number } {
    if (this.#target === undefined) {
      return { across: 0, down: 0 };
    }
    const right = this.#target.column - this.screenX - LOOK.middle;
    const isBelow = this.#target.row > this.screenY + FACE_LINE + LOOK.below;
    const steps = Math.abs(right) > LOOK.far && !isBelow ? LOOK.wide : 1;
    return {
      across: Math.abs(right) < LOOK.near ? 0 : Math.sign(right) * steps,
      down: isBelow ? 1 : 0,
    };
  }
}

/** Puts a part of the face on the bowl. A dot changes nothing, and nothing leaves the bowl. */
function put(lines: string[], line: number, part: string): void {
  const before = lines[line];
  if (before === undefined) {
    return;
  }
  lines[line] = Array.from(before, (point, column) => {
    const next = part.charAt(column);
    return point === "." || next === "." || next === "" ? point : next;
  }).join("");
}

const PAINT = {
  dark: 0.85,
  noodle: 0.32,
  red: parseColor("#ff9696"),
  redPart: 0.55,
  rim: 0.3,
  shade: parseColor("#78501e"),
  shadePart: 0.3,
  tear: parseColor("#8fd3ff"),
  white: parseColor("#ffffff"),
} as const;

function createColors({ colors }: Theme): ReadonlyMap<string, Rgb> {
  const bowl = colors.asks;
  const noodle = mix(colors.accent, PAINT.white, PAINT.noodle);
  return new Map([
    ["B", bowl],
    ["C", mix(bowl, PAINT.red, PAINT.redPart)],
    ["E", mix(bowl, [0, 0, 0], PAINT.dark)],
    ["G", colors.ok],
    ["N", noodle],
    ["R", mix(bowl, PAINT.white, PAINT.rim)],
    ["T", mix(bowl, PAINT.red, PAINT.redPart)],
    ["W", PAINT.tear],
    ["n", mix(noodle, PAINT.shade, PAINT.shadePart)],
  ]);
}

interface Cell {
  readonly char: string;
  readonly front: ReturnType<typeof toRgba>;
  readonly ground: ReturnType<typeof toRgba>;
}

/** Two points in one cell. A full cell is a background, so that the grain shows on it. */
function drawCell(upper: Rgb | undefined, lower: Rgb | undefined): Cell | undefined {
  const nothing = toRgba([0, 0, 0], 0);
  if (upper === undefined) {
    return lower === undefined ? undefined : { char: "▄", front: toRgba(lower), ground: nothing };
  }
  if (lower === undefined) {
    return { char: "▀", front: toRgba(upper), ground: nothing };
  }
  const isFull = upper === lower;
  return { char: isFull ? " " : "▄", front: toRgba(lower), ground: toRgba(upper) };
}
