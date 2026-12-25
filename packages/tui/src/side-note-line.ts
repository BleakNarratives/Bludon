import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';
import type { SideNote } from '@udon/events';

import { toStyledText } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Role, Theme } from './theme.ts';

const TINT = { bar: 0.8, ground: 0.12 } as const;
const INDENT = 2;

/** What each kind of note is called, and its color. */
export const KINDS = {
  choice: { name: 'the agent decided', role: 'works' },
  fact: { name: 'you should know', role: 'info' },
} as const satisfies Record<SideNote['kind'], { name: string; role: Role }>;

/** The title of a note, above the message box. It stays there until the developer opens it. */
export class SideNoteLine {
  public readonly root: BoxRenderable;
  readonly #bar: BoxRenderable;
  readonly #body: BoxRenderable;
  readonly #text: TextRenderable;
  #theme: Theme;
  #note: SideNote | undefined;

  public constructor(context: RenderContext, theme: Theme, onOpen: () => void) {
    this.#theme = theme;
    this.root = new BoxRenderable(context, {
      flexDirection: 'row',
      flexShrink: 0,
      marginBottom: 1,
      onMouseUp: onOpen,
      visible: false,
      width: '100%',
    });
    this.#bar = new BoxRenderable(context, { flexShrink: 0, width: 1 });
    this.#body = new BoxRenderable(context, {
      flexGrow: 1,
      flexShrink: 1,
      paddingLeft: INDENT,
      paddingRight: INDENT,
    });
    this.#text = new TextRenderable(context, { selectable: false, width: '100%' });
    this.#body.add(this.#text);
    this.root.add(this.#bar);
    this.root.add(this.#body);
  }

  public show(note: SideNote | undefined): void {
    if (note !== this.#note) {
      this.#note = note;
      this.repaint(this.#theme);
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.root.visible = this.#note !== undefined;
    if (this.#note === undefined) {
      return;
    }
    const { name, role } = KINDS[this.#note.kind];
    this.#bar.backgroundColor = tintOf(theme, TINT.bar, role);
    this.#body.backgroundColor = tintOf(theme, TINT.ground, role);
    this.#text.content = toStyledText([
      { color: inkOf(theme, STRENGTH.full, role), isBold: true, text: name },
      { color: inkOf(theme, STRENGTH.faint), text: '  ctrl+n reads it\n' },
      { color: inkOf(theme), text: this.#note.title },
    ]);
  }
}
