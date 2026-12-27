import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

import { describeLive, nameLive } from './actions.ts';
import { onClick } from './click.ts';
import { createCommandBlock, needsBlock } from './command-block.ts';
import type { BlockStyle } from './command-block.ts';
import { drawSpinner, toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { LiveCall } from './transcript.ts';

const TICKS_IN_SECOND = 8;
/** Before that, the seconds say nothing. */
const SLOW_SECONDS = 3;
const SECONDS_IN_MINUTE = 60;
/** A long command must not push the messages that wait out of view. */
const COMMAND_LINES = 3;
/** Under the word that says what runs. */
const INDENT = 2;

export interface LiveState {
  readonly call: LiveCall | undefined;
  readonly now: number;
  /** What a place does that opens. It counts more than a call. */
  readonly step: string | undefined;
  /** How many messages Udon has not read yet. */
  readonly waiting: number;
}

/** What Udon does now, at the end of the chat. A long command stands under it as code. */
export class LiveLine {
  public readonly root: BoxRenderable;
  readonly #line: TextRenderable;
  #block: Renderable | undefined;
  /** The command in the block. */
  #command = '';
  /** The developer clicked on the command to see all of it. */
  #isOpen = false;
  /** What the seconds are about. */
  #subject = '';
  #ticks = 0;

  public constructor(context: RenderContext) {
    this.root = new BoxRenderable(context, {
      flexShrink: 0,
      marginTop: 1,
      ...onClick(() => {
        this.#isOpen = !this.#isOpen;
        this.#removeBlock();
      }),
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

  public tick({ call, now, step, waiting }: LiveState, style: BlockStyle): void {
    const hasBlock =
      step === undefined &&
      call !== undefined &&
      !call.isShown &&
      needsBlock(call.tool, call.target);
    const text = step ?? (hasBlock ? `${nameLive(call.tool)} a command` : describeLive(call));
    this.#count(step ?? (call === undefined ? text : `${call.tool} ${call.target}`));
    this.#showBlock(hasBlock ? call.target : '', style);
    this.root.visible = true;
    const seconds = Math.floor(this.#ticks / TICKS_IN_SECOND);
    const { theme } = style;
    const time = seconds < SLOW_SECONDS ? '' : `  ${describeTime(seconds)}`;
    this.#line.content = toStyledText([
      { color: inkOf(theme, STRENGTH.full, 'works'), isBold: true, text: `${drawSpinner(now)} ` },
      { color: inkOf(theme), text },
      {
        color: inkOf(theme, STRENGTH.faint),
        text: `${time}${step === undefined ? `  ${describeEscape(waiting)}` : ''}`,
      },
    ]);
  }

  /** The colors changed, so the next tick draws the block again. */
  public repaint(): void {
    this.#removeBlock();
  }

  #count(subject: string): void {
    if (subject !== this.#subject) {
      this.#isOpen = false;
    }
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
      this.#block = createCommandBlock(
        command,
        this.#isOpen ? Number.POSITIVE_INFINITY : COMMAND_LINES,
        style,
      );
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

function describeTime(seconds: number): string {
  const minutes = Math.floor(seconds / SECONDS_IN_MINUTE);
  const rest = `${seconds % SECONDS_IN_MINUTE}s`;
  return minutes === 0 ? rest : `${minutes}m ${rest}`;
}

/** Nothing stops a place that opens, so this is only for the work of the agent. */
function describeEscape(waiting: number): string {
  if (waiting === 0) {
    return 'esc stops';
  }
  return `esc reads your ${waiting === 1 ? 'message' : `${waiting} messages`} now`;
}
