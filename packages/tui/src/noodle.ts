import type { Brush, Paint } from './brush.ts';

/** Each cell of Braille has 2 by 4 points, so a curve is smooth. */
const ACROSS = 2;
const BASE = 2;
const DOWN = 4;
const FIRST_BRAILLE = 0x28_00;
/** The dots of one cell, by row and then by column, as Unicode numbers them. */
const DOTS = ['14', '25', '36', '78'].map((row) =>
  Array.from(row, (dot) => BASE ** (Number(dot) - 1)),
);
const THICKNESS = 3;
const WAVE = { length: 6.2, size: 2.6, ticks: 11 } as const;

export type Dot = readonly [across: number, down: number];

/** One long noodle from the top to the bottom, which moves slowly. */
export function drawNoodle(brush: Brush, column: number, now: number): void {
  const dots: Dot[] = [];
  for (let point = 0; point < brush.height * DOWN; point += 1) {
    const middle = column * ACROSS + WAVE.size * Math.sin(point / WAVE.length + now / WAVE.ticks);
    for (let wide = 0; wide < THICKNESS; wide += 1) {
      dots.push([Math.round(middle) + wide, point]);
    }
  }
  drawDots(brush, dots, { role: 'accent' });
}

/** Draws points that are smaller than a cell. */
export function drawDots(brush: Brush, dots: readonly Dot[], paint: Paint): void {
  const cells = new Map<string, Set<number>>();
  for (const [across, down] of dots) {
    const [left, top] = [Math.round(across), Math.round(down)];
    const dot = DOTS[top % DOWN]?.[left % ACROSS];
    if (dot !== undefined) {
      const cell = `${Math.floor(left / ACROSS)} ${Math.floor(top / DOWN)}`;
      cells.set(cell, (cells.get(cell) ?? new Set()).add(dot));
    }
  }
  for (const [cell, some] of cells) {
    const [at = 0, row = 0] = cell.split(' ').map(Number);
    const sum = some.values().reduce((all, dot) => all + dot, 0);
    brush.write([at, row], String.fromCodePoint(FIRST_BRAILLE + sum), paint);
  }
}
