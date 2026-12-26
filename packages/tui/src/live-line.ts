import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

import { describeLive, nameLive } from './actions.ts';
import { createCommandBlock, needsBlock } from './command-block.ts';
import type { BlockStyle } from './command-block.ts';
import { drawSpinner, toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { LiveCall } from './transcript.ts';

const TICKS_IN_SECOND = 8;
/** Before that, the seconds say nothing. */
const SLOW_SECONDS = 3;
const COMMAND_LINES = 10;

export interface LiveState {
  readonly call: LiveCall | undefined;
  /** What esc does. Nothing stops a place that opens. */
  readonly esc: string;
  readonly now: number;
  /** What a place does that opens. It counts more than a call. */
  readonly step: string | undefined;
}

/** What Udon does now, at the end of the chat. A long command stands under it as code. */
export class LiveLine {
  public readonly root: BoxRenderable;
  readonly #line: TextRenderable;
  #block: Renderable | undefined;
  #shown = '';
  #ticks = 0;

  public constructor(context: RenderContext) {
    this.root = new BoxRenderable(context, {
      flexShrink: 0,
      marginTop: 1,
      visible: false,
      width: '100%',
    });
    this.#line = new TextRenderable(context, { height: 1, truncate: true, width: '100%' });
    this.root.add(this.#line);
  }

  public hide(): void {
    this.root.visible = false;
    this.#ticks = 0;
    this.#show('');
  }

  public tick({ call, esc, now, step }: LiveState, style: BlockStyle): void {
    const hasBlock = step === undefined && call !== undefined && needsBlock(call.tool, call.target);
    const text = step ?? (hasBlock ? nameLive(call.tool) : describeLive(call));
    this.#ticks += 1;
    this.#show(
      hasBlock ? call.target : text,
      hasBlock ? () => createCommandBlock(call.target, COMMAND_LINES, style) : undefined,
    );
    this.root.visible = true;
    const seconds = Math.floor(this.#ticks / TICKS_IN_SECOND);
    const { theme } = style;
    const time = seconds < SLOW_SECONDS ? '' : `  ${seconds}s`;
    this.#line.content = toStyledText([
      { color: inkOf(theme, STRENGTH.full, 'works'), isBold: true, text: `${drawSpinner(now)} ` },
      { color: inkOf(theme), text },
      {
        color: inkOf(theme, STRENGTH.faint),
        text: `${time}${step === undefined ? `  ${esc}` : ''}`,
      },
    ]);
  }

  /** The colors changed, so the next tick draws the block again. */
  public repaint(): void {
    this.#block?.destroyRecursively();
    this.#block = undefined;
    this.#shown = '';
  }

  #show(shown: string, create?: () => Renderable): void {
    if (shown === this.#shown) {
      return;
    }
    this.#shown = shown;
    this.#ticks = 0;
    this.#block?.destroyRecursively();
    this.#block = create?.();
    if (this.#block !== undefined) {
      this.root.add(this.#block);
    }
  }
}
