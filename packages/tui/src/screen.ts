import { decodePasteBytes } from '@opentui/core';
import type { CliRenderer, KeyEvent, MouseEvent, RenderContext, Selection } from '@opentui/core';

import type { Backend, ModelChoice } from './backend.ts';
import { endTalk, stopAndClose } from './end-talk.ts';
import type { Ending, LeftSession } from './end-talk.ts';
import { pressKey } from './keys.ts';
import { Layout } from './layout.ts';
import { openCommand } from './open-command.ts';
import type { CommandHost } from './open-command.ts';
import { Panels } from './panels.ts';
import { SessionView } from './session-view.ts';
import { Stage } from './stage.ts';
import { Talk } from './talk.ts';

const TICK_MS = 125;

export interface ScreenOptions {
  readonly backend: Backend;
  /** `<provider>/<model>` */
  readonly model: string;
  /** The session to open first, or `true` for the list of them, or the list of the agents. It keeps its own model without one. */
  readonly earlier?:
    'agents' | true | { readonly id: string; readonly model: string | undefined } | undefined;
}

/** The one screen of Udon: a session. */
export class Screen implements CommandHost {
  public readonly context: RenderContext;
  public readonly backend: Backend;
  public readonly stage: Stage;
  public readonly view: SessionView;
  readonly #renderer: CliRenderer;
  readonly #layout: Layout;
  readonly #panels: Panels;
  readonly #earlier: ScreenOptions['earlier'];
  readonly #left = Promise.withResolvers<Ending>();
  #talk: Talk;
  #model: ModelChoice;
  #branch: string | undefined;
  #wasWorking = false;
  /** The session can still send news, and nothing can draw it any more. */
  #hasLeft = false;

  public constructor(renderer: CliRenderer, { backend, earlier, model }: ScreenOptions) {
    this.#earlier = earlier;
    this.#renderer = renderer;
    this.context = renderer.root.ctx;
    this.backend = backend;
    this.#model = { id: model, name: model, source: '' };
    this.stage = new Stage(renderer, backend.settings, (theme) => {
      this.view.repaint(theme);
      this.#panels.current?.repaint(theme);
      this.#showTitle();
    });
    this.#talk = this.#createTalk();
    this.view = new SessionView(this.context, this.theme, {
      onCommand: (command) => {
        openCommand(command, this);
      },
      talk: this.#talk,
    });
    this.#layout = new Layout(this.context, this.view.children);
    this.#panels = new Panels(this, this.#layout, this.view);
    renderer.root.add(this.#layout.root);
    this.#listen();
    this.#fit();
    this.#showTitle();
    this.view.composer.focus();
  }

  public get theme(): Stage['theme'] {
    return this.stage.theme;
  }

  public get talk(): Talk {
    return this.#talk;
  }

  /** The model of this session. A new session takes the one that the developer chose last. */
  public get model(): Pick<ModelChoice, 'id' | 'name'> {
    const { model } = this.#talk.transcript.facts;
    return model === undefined || model.id === this.#model.id ? this.#model : model;
  }

  /** Runs until the developer leaves. */
  public async run(): Promise<LeftSession> {
    const timer = setInterval(() => {
      this.#tick();
    }, TICK_MS);
    void this.#readBranch();
    void this.#readModelName();
    void this.#cleanUp();
    if (this.#earlier === true || this.#earlier === 'agents') {
      openCommand(this.#earlier === true ? 'sessions' : 'agents', this);
    } else if (this.#earlier !== undefined) {
      void this.startSession(this.#earlier.id, this.#earlier.model);
    }
    const how = await this.#left.promise;
    this.#hasLeft = true;
    this.close();
    clearInterval(timer);
    this.stage.leave();
    return endTalk(this.#talk, how);
  }

  public readonly open: CommandHost['open'] = (panel) => {
    this.#panels.open(panel);
  };

  public readonly close = (): void => {
    this.#panels.close();
  };

  public readonly isOpen: CommandHost['isOpen'] = (panel) => this.#panels.current === panel;

  public readonly leave = (how: Ending): void => {
    this.#left.resolve(how);
  };

  /** Starts a new session, or opens an earlier one. */
  public readonly startSession = async (id?: string, model?: string): Promise<void> => {
    const old = this.#talk;
    this.#talk = this.#createTalk();
    this.view.open(this.#talk);
    this.#showTitle();
    const closing = stopAndClose(old);
    this.#talk.startAfter(closing);
    await closing;
    if (id !== undefined) {
      await this.#talk.resume(id, model);
      this.#showTitle();
    }
  };

  public readonly useModel = async (model: ModelChoice): Promise<void> => {
    this.#model = model;
    await this.#talk.use(model);
    this.#showTitle();
    this.view.tell(`${model.name} from now on`);
    await this.save();
  };

  public readonly save = async (): Promise<void> => {
    const { look } = this.stage;
    await this.backend.saveSettings({ ...look, model: this.#model.id });
  };

  public readonly copy = async (text: string): Promise<void> => {
    if (text.trim() !== '') {
      this.#renderer.copyToClipboardOSC52(text);
      await this.backend.copy(text);
      this.view.tell('copied');
    }
  };

  #createTalk(): Talk {
    const talk = new Talk(this.backend, this.#model.id, {
      onChange: () => {
        if (talk === this.#talk && !this.#hasLeft) {
          this.view.chat.update();
        }
      },
      onRecipe: {
        allow: async (question, signal) => this.#panels.recipe.allow(question, signal),
        askValue: async (name, signal) => this.#panels.recipe.askValue(name, signal),
      },
      onRemote: async (place, signal) => this.#panels.askRemote(place, signal),
    });
    return talk;
  }

  #listen(): void {
    const { keyInput, root } = this.#renderer;
    keyInput.on('keypress', (key) => {
      this.#press(key);
    });
    keyInput.on('paste', (event) => {
      if (this.#panels.current?.paste?.(decodePasteBytes(event.bytes)) === true) {
        event.preventDefault();
      }
    });
    root.onMouse = (event: MouseEvent) => {
      const point = { column: event.x, row: event.y };
      if (event.type === 'down') {
        this.view.click(point);
      } else {
        this.view.look(point);
      }
    };
    this.#renderer.on('selection', (selection: Selection) => {
      void this.copy(selection.getSelectedText());
    });
    // The terminal was closed, or somebody stopped the program.
    this.#renderer.on('destroy', () => {
      this.leave('goes on');
    });
    this.#renderer.on('resize', () => {
      this.#fit();
    });
  }

  #press(key: KeyEvent): void {
    this.view.type();
    if (key.ctrl && key.name === 'c') {
      key.preventDefault();
      this.#interrupt();
      return;
    }
    const isUsed = pressKey(key, {
      closePanel: () => {
        this.close();
      },
      panel: this.#panels.current,
      stop: () => {
        void this.#talk.interrupt();
      },
      view: this.view,
    });
    if (isUsed) {
      key.preventDefault();
    }
  }

  /** The first Ctrl+C stops the work, so that nobody loses it by accident. */
  #interrupt(): void {
    if (this.#talk.isWorking) {
      this.view.tell('ctrl+c again leaves');
      void this.#stopAll();
      return;
    }
    this.leave('ends');
  }

  async #stopAll(): Promise<void> {
    const { composer } = this.view;
    const unread = await this.#talk.stop();
    composer.text = [...unread, composer.text].filter((text) => text !== '').join('\n');
  }

  #tick(): void {
    const { isWorking, transcript } = this.#talk;
    if (this.#wasWorking && !isWorking) {
      void this.#readBranch();
    }
    this.#wasWorking = isWorking;
    this.stage.tick(this.view.tick(this.#panels.current?.isAsking ?? false));
    this.#panels.current?.tick?.();
    const { facts } = transcript;
    const { sandbox = this.backend.sandbox ?? null } = facts;
    this.view.showStatus({
      branch: this.#branch,
      facts,
      hasIcons: this.backend.hasIcons,
      model: this.model.name,
      movesTo: this.#talk.opening?.movesTo,
      place: this.#talk.machine.place,
      sandbox,
    });
  }

  #fit(): void {
    this.#layout.fit();
    this.view.composer.fit(this.#layout.isHigh);
  }

  #showTitle(): void {
    const { folder, version } = this.backend;
    const { name } = this.model;
    const source = name === this.#model.name ? this.#model.source : '';
    this.view.setTitle({ folder, model: source === '' ? name : `${name} with ${source}`, version });
  }

  async #readBranch(): Promise<void> {
    this.#branch = await this.backend.readBranch();
  }

  /** Old sandboxes take room. The developer does not wait for this, and it can fail in peace. */
  async #cleanUp(): Promise<void> {
    try {
      const { length } = await this.backend.cleanUp();
      if (length > 0) {
        this.view.tell(`${length} old with work: /clean`);
      }
    } catch {
      // The next start tries again.
    }
  }

  /** The name comes a moment later, so the screen does not wait for it. */
  async #readModelName(): Promise<void> {
    const models = await this.backend.listModels();
    const model = models.find(({ id }) => id === this.#model.id);
    // By then, the developer can have left.
    if (model !== undefined && !this.#hasLeft) {
      this.#model = model;
      this.#showTitle();
    }
  }
}
