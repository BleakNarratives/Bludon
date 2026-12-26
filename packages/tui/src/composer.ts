import { BoxRenderable, TextareaRenderable } from '@opentui/core';
import type { KeyBinding, RenderContext } from '@opentui/core';

import { Edge } from './edge.ts';
import type { Point } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Mood, Theme } from './theme.ts';

const KEYS: KeyBinding[] = [
  { action: 'submit', name: 'return' },
  { action: 'newline', name: 'return', shift: true },
  { action: 'newline', meta: true, name: 'return' },
  { action: 'newline', ctrl: true, name: 'j' },
];

const MAX_LINES = 8;
const PADDING = 3;
/** The rows between the edge and the text on a high screen. */
const AIR = 1;

export interface ComposerState {
  readonly mood: Mood;
  readonly now: number;
  readonly isNew: boolean;
  /** The small face, when the bowl is out of view. */
  readonly face: string;
  /** A short message, for example after a copy. */
  readonly news: string;
  readonly runsCommand: boolean;
  /** What stands in the empty box, when it is no chat. */
  readonly input?: string;
  /** The most logical next message. Empty when there is none. */
  readonly suggestion: string;
}

export interface ComposerEvents {
  /** `typed` still has its spaces at the start and at the end. */
  readonly onSend: (text: string, typed: string) => void;
  readonly onChange: (text: string) => void;
}

/** The box for the message. */
export class Composer {
  public readonly root: BoxRenderable;
  readonly #edge: Edge;
  readonly #input: TextareaRenderable;
  #theme: Theme;

  public constructor(context: RenderContext, theme: Theme, { onChange, onSend }: ComposerEvents) {
    this.#theme = theme;
    this.root = new BoxRenderable(context, {
      flexShrink: 0,
      paddingBottom: 1,
      paddingLeft: PADDING,
      paddingRight: PADDING,
      paddingTop: 1,
      width: '100%',
    });
    this.#edge = new Edge(context, theme);
    this.#input = new TextareaRenderable(context, {
      backgroundColor: 'transparent',
      focusedBackgroundColor: 'transparent',
      keyBindings: KEYS,
      maxHeight: MAX_LINES,
      minHeight: 1,
      onContentChange: () => {
        onChange(this.#input.plainText);
      },
      onSubmit: () => {
        const typed = this.#input.plainText;
        const text = typed.trim();
        if (text !== '') {
          onSend(text, typed);
        }
      },
      width: '100%',
      wrapMode: 'word',
    });
    this.root.add(this.#edge);
    this.root.add(this.#input);
    this.repaint(theme);
  }

  public get caret(): Point {
    const { screenX, screenY, visualCursor } = this.#input;
    return { column: screenX + visualCursor.visualCol, row: screenY + visualCursor.visualRow };
  }

  public get text(): string {
    return this.#input.plainText;
  }

  public set text(text: string) {
    this.#input.setText(text);
    this.#input.gotoBufferEnd();
  }

  public focus(): void {
    this.#input.focus();
  }

  public blur(): void {
    this.#input.blur();
  }

  public flash(): void {
    this.#edge.flash();
  }

  /** Puts messages that nobody has read before the text that stands here. */
  public putBack(messages: readonly string[]): void {
    this.text = [...messages, this.text].filter((text) => text !== '').join('\n');
  }

  /** On a high screen, the box has more air. */
  public fit(isHigh: boolean): void {
    this.root.paddingTop = 1 + (isHigh ? AIR : 0);
    this.root.paddingBottom = 1 + (isHigh ? AIR : 0);
  }

  public tick(state: ComposerState): void {
    const { face, mood, now } = state;
    this.#edge.show({
      mood,
      now,
      over: face === '' ? '' : ` ${face} `,
      under: this.#describeKeys(state),
    });
    this.#input.placeholder = describeInput(state);
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#edge.repaint(theme);
    this.#input.textColor = inkOf(theme);
    this.#input.focusedTextColor = inkOf(theme);
    this.#input.placeholderColor = inkOf(this.#theme, STRENGTH.faint);
    this.#input.cursorColor = inkOf(theme);
  }

  #describeKeys({ isNew, mood, news, runsCommand, suggestion }: ComposerState): string {
    if (news !== '') {
      return ` ${news} `;
    }
    if (this.text === '') {
      if (suggestion !== '') {
        return ' tab writes it ';
      }
      return isNew ? ' / commands   ← agents ' : ' ← agents ';
    }
    if (runsCommand) {
      return ' enter runs ';
    }
    return mood === 'works' ? ' enter adds ' : ' enter sends ';
  }
}

function describeInput({ input, isNew, mood, suggestion }: ComposerState): string {
  if (input !== undefined) {
    return input;
  }
  if (mood === 'works') {
    return 'Write at any time';
  }
  if (suggestion !== '') {
    return suggestion;
  }
  return isNew ? 'What should we make?' : 'What is next?';
}
