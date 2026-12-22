import { Renderable } from "@opentui/core";
import type { MouseEvent, OptimizedBuffer, RenderContext } from "@opentui/core";

import { toRgba } from "./color.ts";
import type { Rgb } from "./color.ts";
import { cut, drawSpan } from "./text.ts";
import type { Span } from "./text.ts";
import { inkOf, STRENGTH, tintOf } from "./theme.ts";
import type { Theme } from "./theme.ts";

export interface Row {
  readonly id: string;
  readonly text: string;
  /** Stands after the text, in a column of its own. */
  readonly detail?: string;
  /** Stands on the right. */
  readonly hint?: string;
  /** Stand on the right as small fields of color. */
  readonly colors?: readonly Rgb[];
}

const CHOSEN = 0.18;
const DETAIL_LEFT = 14;
const COLOR_WIDTH = 2;
const PADDING = 2;
const HALF = 0.5;

/** Rows to choose from, with the keys and with the mouse. */
export class List extends Renderable {
  readonly #onChoose: (row: Row) => void;
  readonly #onMove: (row: Row) => void;
  #theme: Theme;
  #rows: readonly Row[] = [];
  #index = 0;

  public constructor(
    context: RenderContext,
    theme: Theme,
    events: { onChoose: (row: Row) => void; onMove?: (row: Row) => void },
  ) {
    super(context, { flexGrow: 1, flexShrink: 1, width: "100%" });
    this.#theme = theme;
    this.#onChoose = events.onChoose;
    this.#onMove =
      events.onMove ??
      (() => {
        // Only some lists show a row before the choice.
      });
  }

  public get chosen(): Row | undefined {
    return this.#rows[this.#index];
  }

  public get count(): number {
    return this.#rows.length;
  }

  /** The chosen row stays in the middle. */
  get #first(): number {
    const last = Math.max(0, this.#rows.length - this.height);
    return Math.max(0, Math.min(last, this.#index - Math.floor(this.height * HALF)));
  }

  public show(rows: readonly Row[], chosenId?: string): void {
    this.#rows = rows;
    this.#index = Math.max(
      0,
      rows.findIndex(({ id }) => id === chosenId),
    );
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  /** One step goes around the end of the list. A page stops there. */
  public move(steps: number): void {
    const { length } = this.#rows;
    if (length === 0) {
      return;
    }
    const next = this.#index + steps;
    this.#choose(
      Math.abs(steps) === 1 ? (next + length) % length : Math.max(0, Math.min(length - 1, next)),
    );
  }

  public accept(): void {
    if (this.chosen !== undefined) {
      this.#onChoose(this.chosen);
    }
  }

  protected override onMouseEvent(event: MouseEvent): void {
    if (event.type === "scroll") {
      this.move(event.scroll?.direction === "up" ? -1 : 1);
      event.stopPropagation();
    }
    if (event.type === "down") {
      const index = this.#first + event.y - this.screenY;
      if (index === this.#index) {
        this.accept();
      } else if (index < this.#rows.length) {
        this.#choose(index);
      }
    }
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const first = this.#first;
    for (const [index, row] of this.#rows.slice(first, first + this.height).entries()) {
      this.#draw(buffer, row, {
        isChosen: first + index === this.#index,
        top: this.screenY + index,
      });
    }
    if (this.#rows.length === 0) {
      const ink = inkOf(this.#theme, STRENGTH.faint);
      drawSpan(
        buffer,
        { column: this.screenX + PADDING, row: this.screenY },
        { color: ink, text: "Nothing here" },
      );
    }
  }

  #choose(index: number): void {
    this.#index = index;
    this.requestRender();
    if (this.chosen !== undefined) {
      this.#onMove(this.chosen);
    }
  }

  #draw(
    buffer: OptimizedBuffer,
    { colors = [], detail = "", hint = "", text }: Row,
    { isChosen, top }: { readonly isChosen: boolean; readonly top: number },
  ): void {
    if (isChosen) {
      buffer.fillRect(this.screenX, top, this.width, 1, tintOf(this.#theme, CHOSEN));
    }
    const right = this.screenX + this.width - PADDING;
    const extra = colors.length * COLOR_WIDTH + hint.length;
    const room = this.width - PADDING - PADDING - extra - (extra > 0 ? 1 : 0);
    const write = (column: number, span: Span): void => {
      drawSpan(buffer, { column, row: top }, span);
    };
    const quiet = inkOf(this.#theme, STRENGTH.quiet);
    const ink = isChosen ? inkOf(this.#theme) : quiet;
    const left = this.screenX + PADDING;
    write(left, { color: ink, isBold: isChosen, text: cut(text, room) });
    write(this.screenX + DETAIL_LEFT, { color: quiet, text: cut(detail, room - DETAIL_LEFT) });
    write(right - hint.length, { color: inkOf(this.#theme, STRENGTH.faint), text: hint });
    for (const [index, color] of colors.entries()) {
      const start = right - (colors.length - index) * COLOR_WIDTH;
      buffer.fillRect(start, top, COLOR_WIDTH, 1, toRgba(color));
    }
  }
}
