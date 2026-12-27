import type { OptimizedBuffer } from '@opentui/core';

import { mix, toRgba } from './color.ts';
import type { Rgb } from './color.ts';

interface Pixel {
  readonly color: Rgb;
  readonly opacity: number;
}

/** One cell shows two points, one over the other. */
export const DOWN = 2;
const NOTHING = toRgba([0, 0, 0], 0);

/** A picture of small squares. What nobody paints lets the ground through. */
export class Pixels {
  public readonly width: number;
  public readonly height: number;
  readonly #points: (Pixel | undefined)[];

  public constructor(columns: number, rows: number) {
    this.width = columns;
    this.height = rows * DOWN;
    this.#points = Array.from({ length: this.width * this.height });
  }

  /** Paints over what stands there already. */
  public set([across, down]: readonly [number, number], color: Rgb, opacity = 1): void {
    const [column, row] = [Math.floor(across), Math.floor(down)];
    if (column < 0 || row < 0 || column >= this.width || row >= this.height || opacity <= 0) {
      return;
    }
    const index = row * this.width + column;
    const under = this.#points[index];
    this.#points[index] =
      under === undefined || opacity >= 1
        ? { color, opacity: Math.min(1, opacity) }
        : {
            color: mix(under.color, color, opacity),
            opacity: Math.max(under.opacity, opacity),
          };
  }

  public draw(buffer: OptimizedBuffer): void {
    for (let row = 0; row < this.height; row += DOWN) {
      for (let column = 0; column < this.width; column += 1) {
        const upper = this.#points[row * this.width + column];
        const lower = this.#points[(row + 1) * this.width + column];
        if (upper !== undefined || lower !== undefined) {
          const [char, front, ground] = drawCell(upper, lower);
          buffer.setCellWithAlphaBlending(column, row / DOWN, char, front, ground);
        }
      }
    }
  }
}

type Ink = ReturnType<typeof toRgba>;

function drawCell(
  upper: Pixel | undefined,
  lower: Pixel | undefined,
): readonly [char: string, front: Ink, ground: Ink] {
  if (upper === undefined) {
    return ['▄', inkOf(lower), NOTHING];
  }
  if (lower === undefined) {
    return ['▀', inkOf(upper), NOTHING];
  }
  if (upper.opacity < 1 && lower.opacity < 1) {
    // Something soft has no edge in the middle of a cell.
    const opacity = (upper.opacity + lower.opacity) / DOWN;
    return [' ', NOTHING, inkOf({ color: mix(upper.color, lower.color, 1 / DOWN), opacity })];
  }
  // A full cell is a background, so that the grain shows on it.
  return upper.color === lower.color && upper.opacity === lower.opacity
    ? [' ', NOTHING, inkOf(upper)]
    : ['▄', inkOf(lower), inkOf(upper)];
}

function inkOf(pixel: Pixel | undefined): Ink {
  return pixel === undefined ? NOTHING : toRgba(pixel.color, pixel.opacity);
}
