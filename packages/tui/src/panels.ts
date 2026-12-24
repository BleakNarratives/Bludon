import type { Layout } from './layout.ts';
import type { Panel, PanelHost } from './panel.ts';
import { RecipeQuestion } from './recipe-question.ts';
import type { SessionView } from './session-view.ts';

/** The place on the right. It shows one panel at a time, and a question that waits comes back. */
export class Panels {
  public readonly question: RecipeQuestion;
  readonly #layout: Layout;
  readonly #view: SessionView;
  #current: Panel | undefined;

  public constructor(host: PanelHost, layout: Layout, view: SessionView) {
    this.question = new RecipeQuestion(host);
    this.#layout = layout;
    this.#view = view;
  }

  public get current(): Panel | undefined {
    return this.#current;
  }

  public open(panel: Panel): void {
    this.#hide();
    this.#current = panel;
    if (panel.ownsKeys) {
      this.#view.composer.blur();
    }
    this.#layout.showPanel(panel.root);
    panel.focus?.();
  }

  public close(): void {
    this.#hide();
    this.question.show();
  }

  #hide(): void {
    const panel = this.#current;
    this.#current = undefined;
    panel?.close();
    this.#layout.hidePanel();
    this.#view.composer.focus();
  }
}
