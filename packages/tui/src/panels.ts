import type { CommandHost } from './command-host.ts';
import type { Layout } from './layout.ts';
import { RoomOpener } from './open-room.ts';
import type { Panel, PanelHost } from './panel.ts';
import { RecipeQuestion } from './recipe-question.ts';
import { askRemote } from './remote-question.ts';
import type { SessionView } from './session-view.ts';
import { WaitingQuestion } from './waiting-question.ts';

/** The place on the right. It shows one panel at a time, and a question that waits comes back. */
export class Panels {
  public readonly recipe: RecipeQuestion;
  readonly #question: WaitingQuestion;
  readonly #layout: Layout;
  readonly #view: SessionView;
  readonly #rooms = new RoomOpener();
  #current: Panel | undefined;

  public constructor(host: PanelHost, layout: Layout, view: SessionView) {
    this.#question = new WaitingQuestion(host);
    this.recipe = new RecipeQuestion(host, this.#question);
    this.#layout = layout;
    this.#view = view;
  }

  public get current(): Panel | undefined {
    return this.#current;
  }

  /** Asks before the files of the project go to another computer. */
  public async askRemote(place: string, signal: AbortSignal): Promise<boolean> {
    return askRemote(this.#question, place, signal);
  }

  public open(panel: Panel): void {
    this.#hide();
    this.#current = panel;
    if (panel.ownsKeys) {
      this.#view.composer.blur();
    }
    this.#layout.showPanel(panel.root, panel.isWide);
    panel.focus?.();
  }

  /** Draws the next moment. A room that starts comes by itself. */
  public tick(host: CommandHost): void {
    this.#rooms.follow(host, this.#current === undefined);
    this.#current?.tick?.();
  }

  public close(): void {
    this.#hide();
    this.#question.show();
  }

  #hide(): void {
    const panel = this.#current;
    this.#current = undefined;
    panel?.close();
    this.#layout.hidePanel();
    this.#view.composer.focus();
  }
}
