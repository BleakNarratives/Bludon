import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { toStyledText } from './text.ts';
import { inkOf, panelOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

/** What opens on the right after a slash command. Esc closes it. */
export interface Panel {
  readonly root: Renderable;
  /** The message box gets no keys while such a panel is open. */
  readonly ownsKeys: boolean;
  /** It covers the chat too. */
  readonly isWide?: boolean;
  /** Takes the cursor. It works only after the panel is on the screen. */
  readonly focus?: () => void;
  /** Gives true when the panel used the key. A panel that only shows something uses none. */
  readonly press?: (key: KeyEvent) => boolean;
  /** Gives true when nobody else may see the text. */
  readonly paste?: (text: string) => boolean;
  /** Udon waits for an answer. */
  readonly isAsking?: boolean;
  /** An agent that shares the screen can use it. Without this, it can only read and close it. */
  readonly isForGuests?: boolean;
  /** The developer gives a key or a password. */
  readonly isSecret?: boolean;
  /** Some parts of a panel move. */
  readonly tick?: () => void;
  readonly repaint: (theme: Theme) => void;
  readonly close: () => void;
}

/** Where a panel opens. Only one is open at a time. */
export interface PanelHost {
  readonly context: RenderContext;
  readonly theme: Theme;
  readonly open: (panel: Panel) => void;
  readonly close: () => void;
  readonly isOpen: (panel: Panel) => boolean;
}

export const PANEL_PADDING = 2;

export interface FrameText {
  readonly title: string;
  readonly keys: string;
}

/** The ground, the title and the keys of a panel. */
export class Frame {
  public readonly root: BoxRenderable;
  public readonly body: BoxRenderable;
  readonly #title: TextRenderable;
  readonly #keys: TextRenderable;
  #text: FrameText;
  #theme: Theme;

  public constructor(context: RenderContext, theme: Theme, text: FrameText) {
    this.#theme = theme;
    this.#text = text;
    this.root = new BoxRenderable(context, { height: '100%', paddingTop: 1, width: '100%' });
    this.body = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1, width: '100%' });
    this.#title = createLine(context);
    this.#title.marginBottom = 1;
    this.#keys = createLine(context);
    this.root.add(this.#title);
    this.root.add(this.body);
    this.root.add(this.#keys);
    this.repaint(theme);
  }

  public setText(text: FrameText): void {
    this.#text = text;
    this.repaint(this.#theme);
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.root.backgroundColor = panelOf(theme);
    this.#title.content = toStyledText([
      { color: inkOf(theme), isBold: true, text: this.#text.title },
    ]);
    this.#keys.content = toStyledText([
      { color: inkOf(theme, STRENGTH.faint), text: this.#text.keys },
    ]);
  }
}

function createLine(context: RenderContext): TextRenderable {
  return new TextRenderable(context, {
    flexShrink: 0,
    height: 1,
    marginLeft: PANEL_PADDING,
    selectable: false,
  });
}
