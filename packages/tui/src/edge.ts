import { Renderable } from '@opentui/core';
import type { OptimizedBuffer, RenderContext } from '@opentui/core';

import { drawSpan } from './text.ts';
import type { Point } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Mood, Role, Theme } from './theme.ts';

const SIDES = 2;
const GROUND = 0.07;
/** The light of the edge. `tail` is its length in cells, and `step` its speed. */
const EDGE = { calm: 0.8, far: 0.35, rest: 0.28, step: 5, tail: 46 } as const;
const LIGHTS = { asks: 'asks', calm: 'ok', works: 'works' } as const satisfies Record<Mood, Role>;
/** After a message, a flash runs once over the edge. */
const FLASH = { ticks: 6, width: 5 } as const;
const BREATH = { depth: 0.4, middle: 0.6, ticks: 5 } as const;
const LABEL_RIGHT = 3;

export interface EdgeState {
  readonly mood: Mood;
  readonly now: number;
  /** Text on the edge: over the box, and under it. */
  readonly over: string;
  readonly under: string;
}

/** The edge of the message box is a light. It runs around the box while Udon works. */
export class Edge extends Renderable {
  #theme: Theme;
  #state: EdgeState = { mood: 'calm', now: 0, over: '', under: '' };
  #sentAt = -FLASH.ticks;

  public constructor(context: RenderContext, theme: Theme) {
    super(context, { height: '100%', left: 0, position: 'absolute', top: 0, width: '100%' });
    this.#theme = theme;
  }

  public show(state: EdgeState): void {
    const { mood, over, under } = this.#state;
    const isMoving = state.mood !== 'calm' || state.now - this.#sentAt <= FLASH.ticks;
    this.#state = state;
    if (isMoving || state.mood !== mood || state.over !== over || state.under !== under) {
      this.requestRender();
    }
  }

  public flash(): void {
    this.#sentAt = this.#state.now;
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const { height, width } = this;
    const right = width - 1;
    const bottom = height - 1;
    buffer.fillRect(
      this.screenX + 1,
      this.screenY + 1,
      width - SIDES,
      height - SIDES,
      tintOf(this.#theme, GROUND),
    );
    for (let column = 0; column <= right; column += 1) {
      const [over, under] = pickCorner(column, right);
      this.#light(buffer, { column, row: 0 }, over);
      this.#light(buffer, { column, row: bottom }, under);
    }
    for (let row = 1; row < bottom; row += 1) {
      this.#light(buffer, { column: 0, row }, '│');
      this.#light(buffer, { column: right, row }, '│');
    }
    this.#label(buffer, this.#state.over, 0);
    this.#label(buffer, this.#state.under, bottom);
  }

  #light(buffer: OptimizedBuffer, { column, row }: Point, char: string): void {
    const color = tintOf(this.#theme, this.#strengthAt({ column, row }), LIGHTS[this.#state.mood]);
    const nothing = tintOf(this.#theme, 0);
    buffer.setCellWithAlphaBlending(
      this.screenX + column,
      this.screenY + row,
      char,
      color,
      nothing,
    );
  }

  #strengthAt({ column, row }: Point): number {
    const { mood, now } = this.#state;
    const across = column / this.width;
    const sent = (now - this.#sentAt) / FLASH.ticks;
    const flash = sent < 1 ? 1 - Math.abs(across - sent) * FLASH.width : 0;
    if (mood === 'asks') {
      return BREATH.middle + BREATH.depth * Math.sin(now / BREATH.ticks);
    }
    if (mood === 'calm') {
      return Math.max(flash, EDGE.calm - (EDGE.calm - EDGE.far) * across);
    }
    const round = (this.width + this.height) * SIDES;
    const place = row === 0 || column === this.width - 1 ? column + row : round - column - row;
    const behind = (now * EDGE.step - place + round * now) % round;
    return Math.max(flash, EDGE.rest + (1 - EDGE.rest) * Math.max(0, 1 - behind / EDGE.tail));
  }

  #label(buffer: OptimizedBuffer, text: string, row: number): void {
    const left = this.screenX + this.width - text.length - LABEL_RIGHT;
    if (text !== '' && left > this.screenX) {
      // A normal space would let the edge show through.
      const solid = text.replaceAll(' ', '\u00A0');
      drawSpan(
        buffer,
        { column: left, row: this.screenY + row },
        { color: inkOf(this.#theme, STRENGTH.quiet), text: solid },
      );
    }
  }
}

function pickCorner(column: number, right: number): readonly [over: string, under: string] {
  if (column === 0) {
    return ['╭', '╰'];
  }
  return column === right ? ['╮', '╯'] : ['─', '─'];
}
