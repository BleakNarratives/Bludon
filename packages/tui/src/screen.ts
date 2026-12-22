import { decodePasteBytes } from '@opentui/core';
import type { CliRenderer, KeyEvent, MouseEvent, RenderContext, Selection } from '@opentui/core';

import type { Backend, ModelChoice } from './backend.ts';
import { pressKey } from './keys.ts';
import { Layout } from './layout.ts';
import { openCommand } from './open-command.ts';
import type { CommandHost } from './open-command.ts';
import type { Panel } from './panel.ts';
import { SessionView } from './session-view.ts';
import { Stage } from './stage.ts';
import { Talk } from './talk.ts';
import type { Theme } from './theme.ts';

const TICK_MS = 125;

export interface ScreenOptions {
  readonly backend: Backend;
  /** `<provider>/<model>` */
  readonly model: string;
}

/** The one screen of Udon: a session. */
export class Screen implements CommandHost {
  public readonly context: RenderContext;
  public readonly backend: Backend;
  public readonly stage: Stage;
  public readonly view: SessionView;
  readonly #renderer: CliRenderer;
  readonly #layout: Layout;
  readonly #left = Promise.withResolvers<boolean>();
  #talk: Talk;
  #model: ModelChoice;
  #panel: Panel | undefined;
  #branch: string | undefined;
  #wasWorking = false;

  public constructor(renderer: CliRenderer, { backend, model }: ScreenOptions) {
    this.#renderer = renderer;
    this.context = renderer.root.ctx;
    this.backend = backend;
    this.#model = { id: model, name: model, source: '' };
    this.stage = new Stage(renderer, backend.settings, (theme) => {
      this.view.repaint(theme);
      this.#panel?.repaint(theme);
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
    renderer.root.add(this.#layout.root);
    this.#listen();
    this.#fit();
    this.#showTitle();
    this.view.composer.focus();
  }

  public get theme(): Theme {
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
  public async run(): Promise<void> {
    const timer = setInterval(() => {
      this.#tick();
    }, TICK_MS);
    void this.#readBranch();
    void this.#readModelName();
    await this.#left.promise;
    clearInterval(timer);
    this.stage.leave();
    await this.#talk.stop();
    await this.#talk.close();
  }

  public readonly open = (panel: Panel): void => {
    this.close();
    this.#panel = panel;
    if (panel.ownsKeys) {
      this.view.composer.blur();
    }
    this.#layout.showPanel(panel.root);
    panel.focus?.();
  };

  public readonly close = (): void => {
    const panel = this.#panel;
    this.#panel = undefined;
    panel?.close();
    this.#layout.hidePanel();
    this.view.composer.focus();
  };

  public readonly isOpen = (panel: Panel): boolean => this.#panel === panel;

  public readonly leave = (): void => {
    this.#left.resolve(true);
  };

  /** Starts a new session, or opens an earlier one. */
  public readonly startSession = async (id?: string): Promise<void> => {
    const old = this.#talk;
    this.#talk = this.#createTalk();
    this.view.open(this.#talk);
    this.#showTitle();
    await old.stop();
    await old.close();
    if (id !== undefined) {
      await this.#talk.resume(id);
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

  #createTalk(): Talk {
    const talk = new Talk(this.backend, this.#model.id, () => {
      if (talk === this.#talk) {
        this.view.chat.update();
      }
    });
    return talk;
  }

  #listen(): void {
    const { keyInput, root } = this.#renderer;
    keyInput.on('keypress', (key) => {
      this.#press(key);
    });
    keyInput.on('paste', (event) => {
      if (this.#panel?.paste?.(decodePasteBytes(event.bytes)) === true) {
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
      void this.#copy(selection.getSelectedText());
    });
    // The terminal was closed, or somebody stopped the program.
    this.#renderer.on('destroy', this.leave);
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
      panel: this.#panel,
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
    this.leave();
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
    this.stage.tick(this.view.tick(this.#panel?.isAsking ?? false));
    const { contextPercent = 0, sessionPercent, weekPercent } = transcript.facts;
    const branch = this.#branch === undefined ? [] : [{ role: 'ok', text: this.#branch } as const];
    this.view.showStatus([
      { role: 'info', text: this.model.name },
      ...branch,
      createLimit('context', contextPercent, 'works'),
      ...(sessionPercent === undefined ? [] : [createLimit('session', sessionPercent)]),
      ...(weekPercent === undefined ? [] : [createLimit('week', weekPercent)]),
    ]);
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

  async #copy(text: string): Promise<void> {
    if (text.trim() !== '') {
      this.#renderer.copyToClipboardOSC52(text);
      await this.backend.copy(text);
      this.view.tell('copied');
    }
  }

  async #readBranch(): Promise<void> {
    this.#branch = await this.backend.readBranch();
  }

  /** The name comes a moment later, so the screen does not wait for it. */
  async #readModelName(): Promise<void> {
    const models = await this.backend.listModels();
    const model = models.find(({ id }) => id === this.#model.id);
    if (model !== undefined) {
      this.#model = model;
      this.#showTitle();
    }
  }
}

function createLimit(
  name: string,
  percent: number,
  role: 'ink' | 'works' = 'ink',
): { readonly percent: number; readonly role: 'ink' | 'works'; readonly text: string } {
  return { percent, role, text: `${name} ${Math.round(percent)}%` };
}
