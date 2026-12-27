import type { CliRenderer } from '@opentui/core';

import { Backdrop } from './backdrop.ts';
import { applyEffects } from './effects.ts';
import { Grain } from './grain.ts';
import { parseLook, strengthOf } from './look.ts';
import type { EffectName, Look } from './look.ts';
import { TerminalReport } from './terminal-report.ts';
import { listThemes } from './theme.ts';
import type { Mood, Theme } from './theme.ts';

/** What stands behind the text: the theme, the light and the effects. */
export class Stage {
  public readonly themes = listThemes();
  public readonly renderer: CliRenderer;
  public readonly report: TerminalReport;
  readonly #backdrop: Backdrop;
  readonly #grain: Grain;
  #onTheme: ((theme: Theme) => void) | undefined;
  #look: Look;
  #theme: Theme;

  public constructor(renderer: CliRenderer, savedLook: unknown) {
    this.renderer = renderer;
    this.report = new TerminalReport(renderer);
    this.#look = parseLook(savedLook);
    this.#theme = this.#findTheme();
    this.#backdrop = new Backdrop(renderer.root.ctx, this.#theme, !this.#hasColors);
    this.#grain = new Grain(renderer, (text) => {
      process.stdout.write(text);
    });
    renderer.root.add(this.#backdrop);
    renderer.addPostProcessFn((buffer) => {
      if (this.#hasColors) {
        applyEffects(buffer, this.#look, this.#theme);
      }
    });
    renderer.on('resize', (width: number, height: number) => {
      this.#backdrop.fit(width, height);
    });
    // The terminal answers a moment after the start.
    renderer.on('capabilities', () => {
      this.#backdrop.setPlain(!this.#hasColors);
      this.#showGrain();
    });
    this.#showGrain();
  }

  public get look(): Look {
    return this.#look;
  }

  public get theme(): Theme {
    return this.#theme;
  }

  public get supported(): ReadonlySet<EffectName> {
    return new Set<EffectName>([
      ...(this.#hasColors ? (['bloom', 'vignette'] as const) : []),
      ...(this.#grain.isSupported ? (['grain'] as const) : []),
    ]);
  }

  get #hasColors(): boolean {
    return this.renderer.capabilities?.rgb === true;
  }

  /** Tells the screen that stands on it about another theme. */
  public tellTheme(listener: (theme: Theme) => void): this {
    this.#onTheme = listener;
    return this;
  }

  public show(look: Look): void {
    const { theme } = this.#look;
    this.#look = look;
    if (look.theme !== theme) {
      this.#theme = this.#findTheme();
      this.#backdrop.repaint(this.#theme);
      this.#onTheme?.(this.#theme);
    }
    this.#showGrain();
    this.renderer.requestRender();
  }

  public tick(mood: Mood): void {
    this.#backdrop.tick(mood);
  }

  public leave(): void {
    this.#grain.remove();
    this.report.clear();
  }

  #showGrain(): void {
    void this.#grain.show(strengthOf(this.#look.effects.grain));
  }

  #findTheme(): Theme {
    const found = this.themes.find(({ name }) => name === this.#look.theme) ?? this.themes[0];
    if (found === undefined) {
      throw new Error('Udon has no themes.');
    }
    return found;
  }
}
