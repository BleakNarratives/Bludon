import { BoxRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { createPictures } from './dropped-view.ts';
import { Edge } from './edge.ts';
import { MessageInput } from './message-input.ts';
import type { DropBackend } from './message-input.ts';
import type { Point } from './text.ts';
import type { Mood, Theme } from './theme.ts';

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

export interface ComposerEvents extends DropBackend {
  /** `typed` still has its spaces at the start and at the end. */
  readonly onSend: (text: string, typed: string) => void;
  readonly onChange: (text: string) => void;
}

/** The box for the message. */
export class Composer {
  public readonly root: BoxRenderable;
  readonly #edge: Edge;
  readonly #input: MessageInput;
  readonly #context: RenderContext;
  #pictures: BoxRenderable;
  /** The files of these pictures. */
  #shown = '';
  #theme: Theme;

  public constructor(
    context: RenderContext,
    theme: Theme,
    { onChange, onSend, readDrop }: ComposerEvents,
  ) {
    this.#context = context;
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
    this.#input = new MessageInput(context, {
      onChange: () => {
        this.#showPictures();
        onChange(this.#input.text);
      },
      onSubmit: () => {
        const typed = this.#input.text;
        const text = typed.trim();
        if (text !== '') {
          onSend(text, typed);
        }
      },
      readDrop,
    });
    this.#pictures = createPictures(context, theme, []);
    this.root.add(this.#edge);
    this.root.add(this.#pictures);
    this.root.add(this.#input.root);
    this.repaint(theme);
  }

  public get caret(): Point {
    const { screenX, screenY, visualCursor } = this.#input.root;
    return { column: screenX + visualCursor.visualCol, row: screenY + visualCursor.visualRow };
  }

  public get text(): string {
    return this.#input.text;
  }

  public set text(text: string) {
    this.#input.text = text;
  }

  public focus(): void {
    this.#input.root.focus();
  }

  public blur(): void {
    this.#input.root.blur();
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
    this.#input.root.placeholder = describeInput(state);
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#edge.repaint(theme);
    this.#input.repaint(theme);
    this.#shown = '';
    this.#showPictures();
  }

  #showPictures(): void {
    const { files } = this.#input;
    const shown = files.map(({ path }) => path).join('\n');
    if (shown === this.#shown) {
      return;
    }
    this.#shown = shown;
    this.#pictures.destroyRecursively();
    this.#pictures = createPictures(this.#context, this.#theme, files);
    this.root.insertBefore(this.#pictures, this.#input.root);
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
    return mood === 'calm' ? ' enter sends ' : ' enter adds ';
  }
}

function describeInput({ input, isNew, mood, suggestion }: ComposerState): string {
  if (input !== undefined) {
    return input;
  }
  // A question waits in the middle of the work too.
  if (mood !== 'calm') {
    return 'Write at any time';
  }
  if (suggestion !== '') {
    return suggestion;
  }
  return isNew ? 'What should we make?' : 'What is next?';
}
