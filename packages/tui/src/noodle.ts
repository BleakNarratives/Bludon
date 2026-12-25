import type { Brush } from './brush.ts';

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

/** One long noodle from the top to the bottom, which moves slowly. */
export function drawNoodle(brush: Brush, column: number, now: number): void {
  const cells = new Map<string, number>();
  for (let point = 0; point < brush.height * DOWN; point += 1) {
    const middle = column * ACROSS + WAVE.size * Math.sin(point / WAVE.length + now / WAVE.ticks);
    for (let wide = 0; wide < THICKNESS; wide += 1) {
      const across = Math.round(middle) + wide;
      const cell = `${Math.floor(across / ACROSS)} ${Math.floor(point / DOWN)}`;
      const dot = DOTS[point % DOWN]?.[across % ACROSS] ?? 0;
      // Two points never share a dot, so a sum is enough.
      cells.set(cell, (cells.get(cell) ?? 0) + dot);
    }
  }
  for (const [cell, dots] of cells) {
    const [at = 0, row = 0] = cell.split(' ').map(Number);
    brush.write([at, row], String.fromCodePoint(FIRST_BRAILLE + dots), { role: 'accent' });
  }
}
