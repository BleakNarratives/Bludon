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
/** Under the word that says what runs. */
const INDENT = 2;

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
  /** The command in the block. */
  #command = '';
  /** What the seconds are about. */
  #subject = '';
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
    this.#count('');
    this.#removeBlock();
  }

  public tick({ call, esc, now, step }: LiveState, style: BlockStyle): void {
    const hasBlock =
      step === undefined &&
      call !== undefined &&
      !call.isShown &&
      needsBlock(call.tool, call.target);
    const text = step ?? (hasBlock ? nameLive(call.tool) : describeLive(call));
    this.#count(step ?? (call === undefined ? text : `${call.tool} ${call.target}`));
    this.#showBlock(hasBlock ? call.target : '', style);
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
    this.#removeBlock();
  }

  #count(subject: string): void {
    this.#ticks = subject === this.#subject ? this.#ticks + 1 : 0;
    this.#subject = subject;
  }

  #showBlock(command: string, style: BlockStyle): void {
    if (command === this.#command) {
      return;
    }
    this.#removeBlock();
    if (command !== '') {
      this.#command = command;
      this.#block = createCommandBlock(command, COMMAND_LINES, style);
      this.#block.marginLeft = INDENT;
      this.#block.width = 'auto';
      this.root.add(this.#block);
    }
  }

  #removeBlock(): void {
    this.#block?.destroyRecursively();
    this.#block = undefined;
    this.#command = '';
  }
}
