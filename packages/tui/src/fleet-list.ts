import { Renderable } from '@opentui/core';
import type { MouseEvent, OptimizedBuffer, RenderContext } from '@opentui/core';

import { Brush } from './brush.ts';
import type { Paint } from './brush.ts';
import { LEAD } from './fleet-watch.ts';
import type { FleetRow } from './fleet-words.ts';
import { drawStrand } from './strand.ts';
import { cut } from './text.ts';
import { STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const ACROSS = 2;
const DOWN = 4;
/** The name and what the agent does. */
const LINES = 2;
const INDENT = 2;
const CHOSEN = 0.12;
/** The noodles get this part of the width. */
const NOODLES = { max: 28, min: 12, part: 0.38 } as const;
/** The bowl is wider than the noodles that come out of it. */
const LEFT = 3;
/** The rest of a noodle after its corner. */
const TAIL = 7;
/** With enough rows, an agent gets two lines and an empty one. */
const HIGH = 3;
/** A wave can use the space of its row. */
const WAVES = { high: 5, low: 1 } as const;
/** So many characters in a tick are a fast model. */
const FAST = 14;
const SLOW_DOWN = 0.88;
const TICKS_IN_BLINK = 6;

export interface FleetListEvents {
  readonly onChoose: (id: string) => void;
  /** How much an agent wrote since the last call. */
  readonly takeChars: (id: string) => number;
}

/** The agents of a fleet. Each one hangs on a noodle that waves as fast as it writes. */
export class FleetList extends Renderable {
  readonly #events: FleetListEvents;
  readonly #levels = new Map<string, number>();
  #theme: Theme;
  #rows: readonly FleetRow[] = [];
  #chosen = LEAD;
  #now = 0;

  public constructor(context: RenderContext, theme: Theme, events: FleetListEvents) {
    super(context, { flexGrow: 1, flexShrink: 1, height: '100%', width: '100%' });
    this.#theme = theme;
    this.#events = events;
  }

  get #rowHeight(): number {
    const fits = Math.floor(this.height / Math.max(1, this.#rows.length));
    return Math.max(1, Math.min(HIGH, fits));
  }

  /** The first row that shows. The chosen one is always in view. */
  get #first(): number {
    const room = Math.floor(this.height / this.#rowHeight);
    const chosen = this.#rows.findIndex(({ id }) => id === this.#chosen);
    return Math.max(0, chosen - room + 1);
  }

  public show(rows: readonly FleetRow[], chosen: string, now: number): void {
    this.#rows = rows;
    this.#chosen = chosen;
    this.#now = now;
    for (const { id } of rows) {
      const speed = 1 - Math.exp(-this.#events.takeChars(id) / FAST);
      this.#levels.set(id, Math.max(speed, (this.#levels.get(id) ?? 0) * SLOW_DOWN));
    }
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override onMouseEvent(event: MouseEvent): void {
    if (event.type === 'down') {
      const index = this.#first + Math.floor((event.y - this.screenY) / this.#rowHeight);
      const row = this.#rows[index];
      if (row !== undefined) {
        this.#events.onChoose(row.id);
      }
    }
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const { height, width } = this;
    const brush = new Brush(buffer, this.#theme, {
      column: this.screenX,
      height,
      row: this.screenY,
      width,
    });
    const share = Math.round(width * NOODLES.part);
    const noodles = Math.max(NOODLES.min, Math.min(NOODLES.max, share));
    const shown = this.#rows.slice(this.#first);
    const high = this.#rowHeight;
    for (const [index, row] of shown.entries()) {
      const area = { column: 0, height: high, row: index * high, width };
      if (row.id === this.#chosen) {
        brush.tint({ ...area, column: noodles, height: Math.min(high, LINES) }, CHOSEN);
      }
      this.#drawRow(brush.cut({ ...area, column: noodles + 1, width: width - noodles - 1 }), row);
    }
    this.#drawNoodles(brush.cut({ column: LEFT, height, row: 0, width: noodles - LEFT }), shown);
  }

  #drawRow(brush: Brush, { hint, name, role, sign, state, text }: FleetRow): void {
    const isNext = state === 'next';
    // A question of an agent glows, and the others are calm.
    const isOff = state === 'works' && this.#now % TICKS_IN_BLINK === 0;
    const paint: Paint = { isBold: !isNext, role, strength: isOff ? STRENGTH.quiet : 1 };
    const right = brush.width - hint.length - 1;
    brush.write([0, 0], sign, paint);
    brush.write([INDENT, 0], cut(name, right - HIGH), {
      isBold: !isNext,
      strength: isNext ? STRENGTH.faint : 1,
    });
    brush.write([right, 0], hint, { strength: STRENGTH.faint });
    const isLow = brush.height === 1;
    const start = isLow ? name.length + DOWN : INDENT;
    const room = (isLow ? right : brush.width) - start - 1;
    const isAsking = state === 'asks' || state === 'failed';
    brush.write([start, isLow ? 0 : 1], cut(text, Math.max(0, room)), {
      role: isAsking ? 'asks' : 'ink',
      strength: isNext ? STRENGTH.faint : STRENGTH.quiet,
    });
  }

  /** The first agent has the lane on the right, so no noodle crosses another. */
  #drawNoodles(brush: Brush, rows: readonly FleetRow[]): void {
    const high = this.#rowHeight;
    const lanes = Math.max(1, Math.min(rows.length, brush.width - TAIL));
    const space = lanes * ACROSS <= brush.width - TAIL ? ACROSS : 1;
    for (const [index, { id, role, state }] of rows.entries()) {
      const isDotted = state === 'next';
      const color = state === 'works' ? 'accent' : role;
      drawStrand(
        brush,
        {
          isDotted,
          lane: Math.max(0, lanes - 1 - index) * space * ACROSS,
          level: this.#levels.get(id) ?? 0,
          paint: { isBold: state === 'asks', role: color, strength: isDotted ? STRENGTH.faint : 1 },
          room: high === 1 ? WAVES.low : WAVES.high,
          size: space,
          turn: index * high * DOWN + (high === 1 ? ACROSS : DOWN),
        },
        this.#now,
      );
    }
  }
}
