import { InputRenderable } from '@opentui/core';
import type { KeyEvent, RenderContext } from '@opentui/core';

import { PANEL_PADDING } from './panel.ts';
import type { Stage } from './stage.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import { pressEscape } from './wizard-dialogs.ts';
import type { WizardView } from './wizard-view.ts';

const MAX_CHARS = 2000;

export interface WizardCareOptions {
  readonly context: RenderContext;
  readonly stage: Pick<Stage, 'theme'>;
  readonly view: WizardView;
  readonly onBack: () => void;
  readonly onDone: () => void;
}

/** The step where the developer says in their own words what matters to them. */
export class WizardCare {
  readonly #options: WizardCareOptions;
  #input: InputRenderable | undefined;
  #answer = '';

  public constructor(options: WizardCareOptions) {
    this.#options = options;
  }

  /** The order for the agent of the first session. Nothing when the developer wrote nothing. */
  public get order(): string | undefined {
    return this.#answer === '' ? undefined : `/care ${this.#answer}`;
  }

  /** `steps` stands over the title. */
  public open(steps: readonly Span[]): void {
    const { context, onBack, onDone, stage, view } = this.#options;
    const ink = inkOf(stage.theme);
    const input = new InputRenderable(context, {
      backgroundColor: 'transparent',
      cursorColor: ink,
      focusedBackgroundColor: 'transparent',
      focusedTextColor: ink,
      marginLeft: PANEL_PADDING,
      marginRight: PANEL_PADDING,
      maxLength: MAX_CHARS,
      placeholder: 'Nobody sees the data of another user, and the code is simple.',
      placeholderColor: inkOf(stage.theme, STRENGTH.faint),
      textColor: ink,
      value: this.#answer,
    });
    this.#input = input;
    const insert = {
      keys: 'enter goes on, also without a word   esc goes back',
      press: (key: KeyEvent) => {
        if (key.name !== 'return') {
          return pressEscape(key, () => {
            this.#leave(onBack);
          });
        }
        this.#leave(onDone);
        return true;
      },
      root: input,
      words: {
        intro:
          'What matters most to you in the work of agents? Write it as you would say it. Udon reads the project and proposes what its agents should watch for. That is the first thing in the chat, and nothing counts before your yes.',
        title: 'The spice: what matters to you',
      },
    };
    view.insert(insert, steps);
    input.focus();
  }

  /** Counts only the first time, because the next step can take a moment. */
  #leave(go: () => void): void {
    if (this.#input !== undefined) {
      this.#answer = this.#input.value.trim();
      this.#input.blur();
      this.#input = undefined;
      go();
    }
  }
}
