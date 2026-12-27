import { InputRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import type { Dialog, Question } from './backend.ts';
import { Finder } from './finder.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { Panel } from './panel.ts';
import { toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const HIDDEN = '•';

interface Open {
  readonly question: Question;
  readonly answer: (text: string) => void;
  readonly stop: (error: Error) => void;
}

export interface AskPanelOptions {
  readonly title: string;
  /** What esc does. The panel only closes without it. */
  readonly onBack?: () => void;
}

/** Asks one question after the other, for example in a sign-in. */
export class AskPanel implements Panel, Dialog {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #onBack: (() => void) | undefined;
  readonly #context: RenderContext;
  readonly #frame: Frame;
  readonly #news: TextRenderable;
  readonly #message: TextRenderable;
  readonly #input: InputRenderable;
  readonly #dots: TextRenderable;
  #finder: Finder | undefined;
  #theme: Theme;
  #open: Open | undefined;
  #secret = '';

  public constructor(context: RenderContext, theme: Theme, { onBack, title }: AskPanelOptions) {
    this.#onBack = onBack;
    this.#context = context;
    this.#theme = theme;
    this.#frame = new Frame(context, theme, {
      keys: `enter answers   esc ${onBack === undefined ? 'stops' : 'goes back'}`,
      title,
    });
    this.root = this.#frame.root;
    const place = {
      flexShrink: 0,
      marginBottom: 1,
      marginLeft: PANEL_PADDING,
      marginRight: PANEL_PADDING,
    };
    this.#news = new TextRenderable(context, { ...place, visible: false, wrapMode: 'char' });
    this.#message = new TextRenderable(context, { ...place, visible: false });
    this.#input = new InputRenderable(context, {
      ...place,
      backgroundColor: 'transparent',
      focusedBackgroundColor: 'transparent',
      visible: false,
    });
    this.#dots = new TextRenderable(context, { ...place, height: 1, visible: false });
    for (const child of [this.#news, this.#message, this.#input, this.#dots]) {
      this.#frame.body.add(child);
    }
    this.repaint(theme);
  }

  /** Red light: Udon waits for the developer. */
  public get isAsking(): boolean {
    return this.#open !== undefined;
  }

  public get isSecret(): boolean {
    return this.#open?.question.isSecret === true;
  }

  public readonly tell = (news: string): void => {
    this.#news.content = news;
    this.#news.visible = true;
  };

  public readonly ask = async (question: Question): Promise<string> => {
    const { promise, reject, resolve } = Promise.withResolvers<string>();
    this.#open = { answer: resolve, question, stop: reject };
    question.signal?.addEventListener('abort', () => {
      reject(new Error('The answer came another way.'));
    });
    this.#show(question);
    try {
      return await promise;
    } finally {
      this.#hide();
    }
  };

  public press(key: KeyEvent): boolean {
    if (key.name === 'escape') {
      this.#onBack?.();
      return this.#onBack !== undefined;
    }
    if (this.#open === undefined) {
      return true;
    }
    if (this.#finder !== undefined) {
      return this.#finder.press(key);
    }
    if (key.name === 'return') {
      const { answer, question } = this.#open;
      answer(question.isSecret === true ? this.#secret : this.#input.value);
      return true;
    }
    if (this.#open.question.isSecret !== true) {
      return false;
    }
    if (key.name === 'backspace') {
      this.#setSecret(this.#secret.slice(0, -1));
    } else if (!key.ctrl && !key.meta && /^[^\p{C}]+$/u.test(key.sequence)) {
      this.#setSecret(this.#secret + key.sequence);
    }
    return true;
  }

  /** Gives true when the text was a secret, which must not go anywhere else. */
  public paste(text: string): boolean {
    const isSecret = this.#open?.question.isSecret === true;
    if (isSecret) {
      this.#setSecret(this.#secret + text.trim());
    }
    return isSecret;
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#frame.repaint(theme);
    this.#finder?.repaint(theme);
    this.#news.fg = inkOf(theme, STRENGTH.quiet);
    this.#message.fg = inkOf(theme);
    this.#dots.fg = inkOf(theme);
    this.#input.textColor = inkOf(theme);
    this.#input.focusedTextColor = inkOf(theme);
    this.#input.placeholderColor = inkOf(theme, STRENGTH.faint);
  }

  /** Whoever waits for the answer hears that none comes. */
  public stop(): void {
    this.#open?.stop(new Error('Stopped. Nothing changed.'));
  }

  public close(): void {
    this.stop();
    this.root.destroyRecursively();
  }

  #show({ choices, isSecret = false, message, placeholder = '' }: Question): void {
    this.#message.content = toStyledText([
      { color: inkOf(this.#theme), isBold: true, text: message },
    ]);
    this.#message.visible = true;
    if (choices !== undefined) {
      this.#finder = new Finder(this.#context, this.#theme, {
        onChoose: ({ id }) => this.#open?.answer(id),
      });
      this.#frame.body.add(this.#finder.root);
      this.#finder.show(choices.map(({ hint = '', id, label }) => ({ hint, id, text: label })));
      this.#finder.focus();
      return;
    }
    this.#setSecret('');
    this.#dots.visible = isSecret;
    this.#input.visible = !isSecret;
    this.#input.value = '';
    this.#input.placeholder = placeholder;
    if (isSecret) {
      this.#input.blur();
    } else {
      this.#input.focus();
    }
  }

  #hide(): void {
    this.#open = undefined;
    this.#secret = '';
    if (this.root.isDestroyed) {
      return;
    }
    this.#finder?.root.destroyRecursively();
    this.#finder = undefined;
    for (const child of [this.#message, this.#input, this.#dots]) {
      child.visible = false;
    }
  }

  #setSecret(secret: string): void {
    this.#secret = secret;
    this.#dots.content = `${HIDDEN.repeat(secret.length)}█`;
  }
}
