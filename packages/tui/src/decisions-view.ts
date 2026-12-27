import { Renderable } from '@opentui/core';
import type { OptimizedBuffer, RenderContext } from '@opentui/core';
import type { Decision } from '@udon/events';

import { Brush } from './brush.ts';
import { drawFork } from './decision-fork.ts';
import { describeState, skipSetup } from './decision-words.ts';
import { drawNoodle } from './noodle.ts';
import { STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

/** Below this, the list has no place next to the fork. */
const MIN_WIDTH = 96;
const LIST = { max: 52, part: 0.4 } as const;
const ROW_HEIGHT = 3;
const TOP = 3;
/** The empty line and the keys. */
const BOTTOM = 3;
const LEFT = 3;
const NOODLE = 4;
const TEXT = 7;
const PADDING = 2;
const GAP = 4;
const GROUND = 0.035;
const CHOSEN = 0.1;
const HALF = 0.5;

export interface DecisionsState {
  readonly decisions: readonly Decision[];
  /** The place of the chosen one. */
  readonly index: number;
  /** The way under the cursor. */
  readonly way: number;
  /** The last line. */
  readonly foot: string;
}

/** All decisions on one long noodle, and the chosen one as a fork. */
export class DecisionsView extends Renderable {
  #theme: Theme;
  #state: DecisionsState = { decisions: [], foot: '', index: 0, way: 0 };
  #now = 0;
  /** The decision whose lines are all on the screen, with the text that stands there. */
  #whole: Decision | undefined;

  public constructor(context: RenderContext, theme: Theme) {
    super(context, { height: '100%', width: '100%' });
    this.#theme = theme;
  }

  /** Nobody can say yes to a text that they do not see. */
  public showsAllOf(decision: Decision): boolean {
    return this.#whole === decision;
  }

  public show(state: DecisionsState): void {
    this.#state = state;
    this.requestRender();
  }

  public tick(): void {
    this.#now += 1;
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const { height, screenX: column, screenY: row, width } = this;
    const brush = new Brush(buffer, this.#theme, { column, height, row, width });
    const { decisions, foot, index, way } = this.#state;
    this.#drawHead(brush);
    brush.write([LEFT, height - BOTTOM + 1], foot, { strength: STRENGTH.quiet });
    const chosen = decisions[index];
    if (chosen === undefined) {
      brush.write([LEFT, TOP], 'The agent has decided nothing without you.', {
        strength: STRENGTH.quiet,
      });
      return;
    }
    const split = width < MIN_WIDTH ? 0 : Math.min(LIST.max, Math.floor(width * LIST.part));
    const middle = { height: height - TOP - BOTTOM, row: TOP };
    if (split > 0) {
      brush.tint({ column: split, height: height - BOTTOM, row: 0, width: width - split }, GROUND);
      this.#drawList(brush.cut({ ...middle, column: 0, width: split }));
    }
    const left = split === 0 ? LEFT : split + GAP;
    const fork = brush.cut({ ...middle, column: left, width: width - left - GAP });
    this.#whole = drawFork(fork, chosen, { now: this.#now, way }) ? chosen : undefined;
  }

  /** One mark for each decision. A full one has the answer of the developer. */
  #drawHead(brush: Brush): void {
    const { decisions } = this.#state;
    let column = brush.write([LEFT, 1], 'Decisions', { isBold: true }) + LEFT;
    for (const { state } of decisions) {
      const isOpen = state === 'open' || state === 'changes';
      column = brush.write([column, 1], isOpen ? '○ ' : '● ', {
        role: isOpen ? 'ink' : 'ok',
        strength: isOpen ? STRENGTH.faint : STRENGTH.full,
      });
    }
    if (decisions.length > 0) {
      const done = decisions.filter(({ state }) => state === 'kept' || state === 'yours').length;
      brush.write([column + 1, 1], `${done} of ${decisions.length}`, { strength: STRENGTH.faint });
    }
  }

  #drawList(brush: Brush): void {
    const { decisions, index: here } = this.#state;
    // The chosen one stays in the middle when not all of them fit.
    const seen = Math.max(1, Math.floor(brush.height / ROW_HEIGHT));
    const last = Math.max(0, decisions.length - seen);
    const first = Math.min(last, Math.max(0, here - Math.floor(seen * HALF)));
    const shown = decisions.slice(first, first + seen);
    const height = shown.length * ROW_HEIGHT;
    drawNoodle(brush.cut({ column: 0, height, row: 0, width: TEXT }), NOODLE, this.#now);
    for (const [index, decision] of shown.entries()) {
      const row = index * ROW_HEIGHT;
      const line = brush.cut({ column: TEXT, height: ROW_HEIGHT, row, width: brush.width - TEXT });
      drawRow(line, decision, first + index === here);
    }
  }
}

function drawRow(brush: Brush, decision: Decision, isHere: boolean): void {
  const { height, width } = brush;
  const { basis, proof, state, title } = decision;
  const isOpen = state === 'open';
  const { role, text } = describeState(decision);
  if (isHere) {
    brush.tint({ column: 0, height: height - 1, row: 0, width: width - 1 }, CHOSEN, role);
  }
  const mark = isOpen || state === 'changes' ? ' ◆ ' : ' ✓ ';
  const column = brush.write([0, 0], mark, { isBold: true, role });
  const room = brush.cut({ column, height, row: 0, width: width - column - PADDING });
  const strength = isOpen || isHere ? STRENGTH.full : STRENGTH.quiet;
  room.write([0, 0], title, { isBold: isHere, strength });
  // The agent chose the command, so the developer sees which one it was.
  const stands = isOpen && basis === 'tried' ? `tried with: ${skipSetup(proof)}` : text;
  room.write([0, 1], stands, { role, strength: STRENGTH.quiet });
}
