import type { CliRenderer } from '@opentui/core';

import type { CommandHost } from './command-host.ts';
import type { Layout } from './layout.ts';
import { findSandbox, ModeSwitch } from './mode.ts';
import { RoomOpener } from './open-room.ts';
import type { Panel, PanelHost } from './panel.ts';
import { Questions } from './questions.ts';
import type { SessionView } from './session-view.ts';
import { Sharing } from './sharing.ts';
import type { TalkEvents } from './talk.ts';

interface PanelPlace {
  readonly layout: Layout;
  readonly renderer: CliRenderer;
  readonly view: SessionView;
}

/** The place on the right. It shows one panel at a time, and a question that waits comes back. */
export class Panels {
  public readonly mode: ModeSwitch;
  public readonly questions: Questions;
  public readonly sharing: Sharing;
  readonly #host: Pick<CommandHost, 'backend' | 'talk'>;
  readonly #layout: Layout;
  readonly #view: SessionView;
  readonly #rooms = new RoomOpener();
  #current: Panel | undefined;

  public constructor(
    host: PanelHost & Pick<CommandHost, 'backend' | 'talk'>,
    { layout, renderer, view }: PanelPlace,
  ) {
    this.questions = new Questions(host);
    this.mode = new ModeSwitch(host.backend.settings);
    this.#host = host;
    this.#layout = layout;
    this.#view = view;
    this.sharing = new Sharing(renderer, host, () => this.#current);
  }

  /** The sandbox of the session. Null for none. */
  public get sandbox(): string | null {
    return findSandbox(this.#host);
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
    this.questions.show();
  }

  #hide(): void {
    const panel = this.#current;
    this.#current = undefined;
    panel?.close();
    this.#layout.hidePanel();
    this.#view.composer.focus();
  }
}

/** The session can ask only after the panels are there, so this looks for them each time. */
export function createDialogs(find: () => Panels): Omit<TalkEvents, 'onChange'> {
  return {
    onCall: async (question, signal) => find().questions.askCall(question, signal),
    onRecipe: {
      allow: async (question, signal) => find().questions.recipe.allow(question, signal),
      askValue: async (name, signal) => find().questions.recipe.askValue(name, signal),
    },
    onRemote: async (place, signal) => find().questions.askRemote(place, signal),
    readMode: () => find().mode.current,
  };
}
