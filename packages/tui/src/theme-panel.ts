import { TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { Finder } from './finder.ts';
import type { Row } from './list.ts';
import type { EffectName, Look } from './look.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { Panel } from './panel.ts';
import { Sliders } from './sliders.ts';
import { inkOf } from './theme.ts';
import type { Theme } from './theme.ts';

const THEME_KEYS = 'enter keeps   tab effects   esc back';
const EFFECT_KEYS = '←→ amount   space on/off   tab themes';

export interface ThemePanelOptions {
  readonly look: Look;
  readonly themes: readonly Theme[];
  readonly supported: ReadonlySet<EffectName>;
  /** The screen shows each look at once. */
  readonly onTry: (look: Look) => void;
  readonly onKeep: () => void;
  readonly onClose: () => void;
}

/** The themes, and the three effects. */
export class ThemePanel implements Panel {
  public readonly isForGuests = true;
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #frame: Frame;
  readonly #finder: Finder;
  readonly #sliders: Sliders;
  readonly #heading: TextRenderable;
  readonly #options: ThemePanelOptions;
  #look: Look;

  public constructor(context: RenderContext, theme: Theme, options: ThemePanelOptions) {
    this.#options = options;
    this.#look = options.look;
    this.#frame = new Frame(context, theme, { keys: THEME_KEYS, title: 'Themes' });
    this.root = this.#frame.root;
    this.#finder = new Finder(context, theme, {
      onChoose: () => {
        options.onKeep();
      },
      onMove: ({ id }) => {
        this.#try({ ...this.#look, theme: id });
      },
    });
    this.#heading = new TextRenderable(context, {
      content: 'Effects',
      flexShrink: 0,
      marginBottom: 1,
      marginLeft: PANEL_PADDING,
      marginTop: 1,
    });
    this.#sliders = new Sliders(context, theme, {
      effects: options.look.effects,
      onChange: (effects) => {
        this.#try({ ...this.#look, effects });
      },
      supported: options.supported,
    });
    this.#frame.body.add(this.#finder.root);
    this.#frame.body.add(this.#heading);
    this.#frame.body.add(this.#sliders);
    this.#finder.show(
      options.themes.map((one) => createThemeRow(one)),
      options.look.theme,
    );
    this.repaint(theme);
  }

  public focus(): void {
    this.#finder.focus();
  }

  public press(key: KeyEvent): boolean {
    if (key.name === 'tab') {
      this.#switch();
      return true;
    }
    if (key.name === 'return') {
      this.#options.onKeep();
      return true;
    }
    return this.#sliders.isActive ? this.#sliders.press(key) : this.#finder.press(key);
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    this.#finder.repaint(theme);
    this.#sliders.repaint(theme);
    this.#heading.fg = inkOf(theme);
  }

  public close(): void {
    this.#options.onClose();
    this.root.destroyRecursively();
  }

  #switch(): void {
    this.#sliders.isActive = !this.#sliders.isActive;
    if (this.#sliders.isActive) {
      this.#finder.blur();
    } else {
      this.#finder.focus();
    }
    const keys = this.#sliders.isActive ? EFFECT_KEYS : THEME_KEYS;
    this.#frame.setText({ keys, title: 'Themes' });
  }

  #try(look: Look): void {
    this.#look = look;
    this.#options.onTry(look);
  }
}

/** One theme with its colors, as a list shows it. */
export function createThemeRow({ colors, ground, name }: Theme): Row {
  return {
    colors: [ground, colors.asks, colors.works, colors.ok, colors.info],
    id: name,
    text: name,
  };
}
