import type { OptimizedBuffer } from '@opentui/core';

import { cut, drawSpan } from './text.ts';
import { inkOf, tintOf } from './theme.ts';
import type { Role, Theme } from './theme.ts';

/** How a text looks. */
export interface Paint {
  readonly isBold?: boolean;
  readonly role?: Role;
  readonly strength?: number;
}

export type Spot = readonly [column: number, row: number];

export interface Area {
  readonly column: number;
  readonly row: number;
  readonly height: number;
  readonly width: number;
}

/** Draws on a part of the screen. Nothing leaves that part. */
export class Brush {
  readonly #area: Area;
  readonly #buffer: OptimizedBuffer;
  readonly #theme: Theme;

  public constructor(buffer: OptimizedBuffer, theme: Theme, area: Area) {
    this.#buffer = buffer;
    this.#theme = theme;
    this.#area = area;
  }

  public get width(): number {
    return this.#area.width;
  }

  public get height(): number {
    return this.#area.height;
  }

  /** Gives the column after the text. */
  public write(
    [column, row]: Spot,
    text: string,
    { isBold = false, role = 'ink', strength = 1 }: Paint = {},
  ): number {
    const shown = cut(text, this.width - column);
    if (row >= 0 && row < this.height && column >= 0 && shown !== '') {
      const point = { column: this.#area.column + column, row: this.#area.row + row };
      drawSpan(this.#buffer, point, {
        color: inkOf(this.#theme, strength, role),
        isBold,
        text: shown,
      });
    }
    return column + Bun.stringWidth(shown);
  }

  public tint({ column, height, row, width }: Area, opacity: number, role: Role = 'ink'): void {
    const top = Math.max(0, row);
    const high = Math.min(this.height, row + height) - top;
    const wide = Math.min(this.width - column, width);
    if (high > 0 && wide > 0) {
      const color = tintOf(this.#theme, opacity, role);
      this.#buffer.fillRect(this.#area.column + column, this.#area.row + top, wide, high, color);
    }
  }

  /** A brush for a part of this part. */
  public cut({ column, height, row, width }: Area): Brush {
    return new Brush(this.#buffer, this.#theme, {
      column: this.#area.column + column,
      height: Math.max(0, Math.min(height, this.height - row)),
      row: this.#area.row + row,
      width: Math.max(0, Math.min(width, this.width - column)),
    });
  }
}
