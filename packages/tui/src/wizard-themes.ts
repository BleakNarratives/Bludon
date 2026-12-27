import type { KeyEvent, RenderContext } from '@opentui/core';

import { Finder } from './finder.ts';
import type { Stage } from './stage.ts';
import type { Span } from './text.ts';
import { createThemeRow } from './theme-panel.ts';
import type { Theme } from './theme.ts';
import { pressEscape } from './wizard-dialogs.ts';
import type { WizardView } from './wizard-view.ts';

export interface WizardThemesOptions {
  readonly context: RenderContext;
  readonly stage: Stage;
  readonly view: WizardView;
  readonly onBack: () => void;
  readonly onChoose: () => void;
}

/** The step with the themes. The whole screen shows each one while the developer looks for one. */
export class WizardThemes {
  readonly #options: WizardThemesOptions;
  #finder: Finder | undefined;

  public constructor(options: WizardThemesOptions) {
    this.#options = options;
  }

  /** `steps` stands over the title. */
  public open(steps: readonly Span[]): void {
    const { context, onBack, onChoose, stage, view } = this.#options;
    const before = stage.look;
    const finder = new Finder(context, stage.theme, {
      // The next step can take a moment, and a second key must not count for it.
      onChoose: () => {
        if (this.#leave()) {
          onChoose();
        }
      },
      onMove: ({ id }) => {
        stage.show({ ...stage.look, theme: id });
      },
    });
    this.#finder = finder;
    const insert = {
      keys: 'type to search   enter keeps it   esc goes back',
      press: (key: KeyEvent) =>
        finder.press(key) ||
        pressEscape(key, () => {
          if (this.#leave()) {
            stage.show(before);
            onBack();
          }
        }),
      root: finder.root,
      words: {
        intro:
          'You will look at it a lot. Move through the list, and the whole screen puts each theme on.',
        title: 'The bowl: how it looks',
      },
    };
    view.insert(insert, steps);
    finder.show(
      stage.themes.map((one) => createThemeRow(one)),
      stage.theme.name,
    );
    finder.focus();
  }

  public repaint(theme: Theme): void {
    this.#finder?.repaint(theme);
  }

  /** Gives true only the first time. */
  #leave(): boolean {
    const isOpen = this.#finder !== undefined;
    this.#finder?.blur();
    this.#finder = undefined;
    return isOpen;
  }
}
