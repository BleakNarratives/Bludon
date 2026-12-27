import { decodePasteBytes, SyntaxStyle, TextareaRenderable } from '@opentui/core';
import type { KeyBinding, PasteEvent, RenderContext } from '@opentui/core';
import { nameDropped, splitDropped, writeDropped } from '@udon/events';
import type { DroppedFile } from '@udon/events';

import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const KEYS: KeyBinding[] = [
  { action: 'submit', name: 'return' },
  { action: 'newline', name: 'return', shift: true },
  { action: 'newline', meta: true, name: 'return' },
  { action: 'newline', ctrl: true, name: 'j' },
];
const MAX_LINES = 8;
const LABEL = 'file';
const LABEL_TINT = 0.25;

/** What a pasted text can start with when it is the path of a file. */
const PATH = /^\s*(?:["']?\/|file:\/\/)/u;

export interface DropBackend {
  /** Gives the files when a pasted text is only their paths, as after a drop on the terminal. */
  readonly readDrop: (pasted: string) => Promise<readonly DroppedFile[]>;
}

export interface InputEvents extends DropBackend {
  readonly onChange: () => void;
  readonly onSubmit: () => void;
}

/** The text of a message. A file in it is one label, which one key deletes as a whole. */
export class MessageInput {
  public readonly root: TextareaRenderable;
  readonly #context: RenderContext;
  /** The file behind each label. */
  readonly #files = new Map<number, DroppedFile>();
  #style: SyntaxStyle | undefined;

  public constructor(context: RenderContext, { onChange, onSubmit, readDrop }: InputEvents) {
    this.#context = context;
    this.root = new TextareaRenderable(context, {
      backgroundColor: 'transparent',
      focusedBackgroundColor: 'transparent',
      keyBindings: KEYS,
      maxHeight: MAX_LINES,
      minHeight: 1,
      onContentChange: onChange,
      onPaste: (event) => {
        const pasted = decodePasteBytes(event.bytes);
        if (PATH.test(pasted)) {
          event.preventDefault();
          void this.#drop(event, readDrop(pasted));
        }
      },
      onSubmit,
      width: '100%',
      wrapMode: 'word',
    });
  }

  /** The files that still stand in the text, in their order. */
  public get files(): readonly DroppedFile[] {
    return this.root.extmarks
      .getVirtual()
      .toSorted((one, other) => one.start - other.start)
      .flatMap(({ id }) => this.#files.get(id) ?? []);
  }

  /** With a link for each label. */
  public get text(): string {
    let rest = this.root.plainText;
    let text = '';
    for (const file of this.files) {
      const label = nameDropped(file);
      const start = rest.indexOf(label);
      if (start !== -1) {
        text += rest.slice(0, start) + writeDropped(file);
        rest = rest.slice(start + label.length);
      }
    }
    return text + rest;
  }

  public set text(text: string) {
    this.root.extmarks.clear();
    this.#files.clear();
    const parts = splitDropped(text);
    if (parts.every((part) => typeof part === 'string')) {
      this.root.setText(text);
      this.root.gotoBufferEnd();
      return;
    }
    this.root.setText('');
    for (const part of parts) {
      if (typeof part === 'string') {
        this.root.insertText(part);
      } else {
        this.#write(part);
      }
    }
  }

  public repaint(theme: Theme): void {
    const old = this.#style;
    this.#style = SyntaxStyle.fromStyles(
      {
        [LABEL]: {
          bg: tintOf(theme, LABEL_TINT, 'info'),
          bold: true,
          fg: inkOf(theme, STRENGTH.full, 'info'),
        },
      },
      this.#context.nativeScene,
    );
    this.root.syntaxStyle = this.#style;
    old?.destroy();
    this.root.textColor = inkOf(theme);
    this.root.focusedTextColor = inkOf(theme);
    this.root.placeholderColor = inkOf(theme, STRENGTH.faint);
    this.root.cursorColor = inkOf(theme);
  }

  async #drop(event: PasteEvent, found: Promise<readonly DroppedFile[]>): Promise<void> {
    const files = await found;
    if (this.root.isDestroyed) {
      return;
    }
    if (files.length === 0) {
      this.root.handlePaste(event);
    }
    for (const file of files) {
      this.#write(file);
      this.root.insertText(' ');
    }
  }

  #write(file: DroppedFile): void {
    const start = this.root.cursorOffset;
    this.root.insertText(nameDropped(file));
    const styleId = this.#style?.getStyleId(LABEL) ?? undefined;
    const id = this.root.extmarks.create({
      end: this.root.cursorOffset,
      start,
      virtual: true,
      ...(styleId !== undefined && { styleId }),
    });
    this.#files.set(id, file);
  }
}
