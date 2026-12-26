import type { Brush, Paint } from './brush.ts';
import { drawDots } from './noodle.ts';
import type { Dot } from './noodle.ts';

const ACROSS = 2;
const RADIUS = 5;
/** A noodle that moves waves, also a little on its way down. */
const WAVE = { across: 4.5, down: 7, sway: 0.7, ticks: 1.6 } as const;
/** The wave grows after the corner, and gets calm again before the text. */
const CALM = 6;
const STEP = 0.5;
const QUARTER = 0.5;
const DOTTED = 3;

export interface Strand {
  /** Where it comes down, in dots from the left. */
  readonly lane: number;
  /** Where it turns to the right, in dots from the top. */
  readonly turn: number;
  /** How high its wave can be, in dots. */
  readonly room: number;
  /** From 0 to 1. It is flat when nobody writes. */
  readonly level: number;
  /** How many dots it is thick. */
  readonly size: number;
  /** Its agent has not started yet. */
  readonly isDotted: boolean;
  readonly paint: Paint;
}

/** One noodle from the bowl to its agent. Its wave is as high as its agent is fast. */
export function drawStrand(brush: Brush, strand: Strand, now: number): void {
  const { isDotted, lane, level, paint, room, size, turn } = strand;
  const start = lane + RADIUS;
  const end = brush.width * ACROSS - 1;
  const dots: Dot[] = [];
  for (let down = 0; down < turn - RADIUS; down += 1) {
    // A thin one has no space next to it.
    const sway = (size - 1) * WAVE.sway * level * Math.sin(down / WAVE.down + now / WAVE.ticks);
    dots.push([lane + sway, down]);
  }
  for (let angle = 0; angle <= QUARTER * Math.PI; angle += STEP / RADIUS) {
    dots.push([start - RADIUS * Math.cos(angle), turn - RADIUS + RADIUS * Math.sin(angle)]);
  }
  for (let across = start; across <= end; across += 1) {
    const calm = Math.min(1, (across - start) / CALM, (end - across) / CALM);
    const height = room * level * calm;
    dots.push([across, turn + height * Math.sin(across / WAVE.across - now / WAVE.ticks)]);
  }
  const shown = isDotted ? dots.filter(([across, down]) => (across + down) % DOTTED < 1) : dots;
  drawDots(
    brush,
    shown.flatMap(([across, down]) =>
      Array.from({ length: size }, (...[, more]): Dot =>
        down < turn - RADIUS ? [across + more, down] : [across, down + more],
      ),
    ),
    paint,
  );
}
