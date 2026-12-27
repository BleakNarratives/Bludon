import { decodePasteBytes } from '@opentui/core';
import type { KeyEvent, MouseEvent, RenderContext, Selection } from '@opentui/core';

import type { Backend, ModelChoice, ScreenOptions } from './backend.ts';
import { endTalk, stopAndClose } from './end-talk.ts';
import type { Ending, LeftSession } from './end-talk.ts';
import { pressKey } from './keys.ts';
import { Layout } from './layout.ts';
import { openCommand, prepareStart } from './open-command.ts';
import type { CommandHost } from './open-command.ts';
import { createDialogs, Panels } from './panels.ts';
import { SessionView } from './session-view.ts';
import type { Stage } from './stage.ts';
import { Talk } from './talk.ts';

const TICK_MS = 125;

/** The one screen of Udon: a session. */
export class Screen implements CommandHost {
  public readonly context: RenderContext;
  public readonly backend: Backend;
  public readonly stage: Stage;
  public readonly view: SessionView;
  public readonly panels: Panels;
  readonly #layout: Layout;
  readonly #earlier: ScreenOptions['earlier'];
  readonly #left = Promise.withResolvers<Ending>();
  #talk: Talk;
  #model: ModelChoice;
  #branch: string | undefined;
  #wasWorking = false;
  /** The session can still send news, and nothing can draw it any more. */
  #hasLeft = false;

  public constructor(stage: Stage, { backend, earlier, model, problem }: ScreenOptions) {
    this.#earlier = earlier;
    this.context = stage.renderer.root.ctx;
    this.backend = backend;
    this.#model = { id: model, name: model, source: '' };
    this.stage = stage.tellTheme((theme) => {
      this.view.repaint(theme);
      this.panels.current?.repaint(theme);
      this.#showTitle();
    });
    this.#talk = this.#createTalk();
    this.view = new SessionView(this.context, this.theme, {
      mayRun: () => this.panels.sharing.mayRun,
      onCommand: (command, rest) => {
        if (this.panels.sharing.refuses(command)) {
          this.view.tell(`an agent wrote /${command}, and only you can do that`);
          return;
        }
        openCommand(command, this, rest);
      },
      readDrop: backend.readDrop,
      sign: (message) => this.panels.sharing.sign(message),
      talk: this.#talk,
    });
    this.#layout = new Layout(this.context, this.view.children);
    this.panels = new Panels(this, { layout: this.#layout, stage, view: this.view });
    this.stage.renderer.root.add(this.#layout.root);
    this.#listen();
    this.#fit();
    this.#showTitle();
    this.view.composer.focus();
    if (problem !== undefined) {
      this.#talk.transcript.note(problem, true);
      this.view.chat.update();
    }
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
    prepareStart(this);
    if (this.#earlier === true || this.#earlier === 'agents') {
      openCommand(this.#earlier === true ? 'sessions' : 'agents', this);
    } else if (this.#earlier !== undefined) {
      void this.startSession(this.#earlier.id, this.#earlier.model);
    }
    const how = await this.#left.promise;
    this.#hasLeft = true;
    this.close();
    this.panels.sharing.stop();
    clearInterval(timer);
    this.stage.leave();
    return endTalk(this.#talk, how);
  }

  public readonly open: CommandHost['open'] = (panel) => {
    this.panels.open(panel);
  };

  public readonly close = (): void => {
    this.panels.close();
  };

  public readonly isOpen: CommandHost['isOpen'] = (panel) => this.panels.current === panel;

  public readonly leave = (how: Ending): void => {
    this.#left.resolve(how);
  };

  /** Starts a new session, or opens an earlier one. */
  public readonly startSession = async (id?: string, model?: string): Promise<void> => {
    this.panels.sharing.endSession();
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
    await this.backend.saveSettings({
      ...look,
      mode: this.panels.mode.current,
      model: this.#model.id,
    });
  };

  public readonly copy = async (text: string): Promise<void> => {
    if (text.trim() !== '') {
      this.stage.renderer.copyToClipboardOSC52(text);
      await this.backend.copy(text);
      this.view.tell('copied');
    }
  };

  #createTalk(): Talk {
    const talk = new Talk(this.backend, this.#model.id, {
      ...createDialogs(() => this.panels),
      onChange: () => {
        if (talk === this.#talk && !this.#hasLeft) {
          this.view.chat.update();
        }
      },
    });
    return talk;
  }

  #listen(): void {
    const { keyInput, root } = this.stage.renderer;
    keyInput.on('keypress', (key) => {
      this.#press(key);
    });
    keyInput.on('paste', (event) => {
      if (this.panels.current?.paste?.(decodePasteBytes(event.bytes)) === true) {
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
    this.stage.renderer.on('selection', (selection: Selection) => {
      void this.copy(selection.getSelectedText());
    });
    // The terminal was closed, or somebody stopped the program.
    this.stage.renderer.on('destroy', () => {
      this.leave('goes on');
    });
    this.stage.renderer.on('resize', () => {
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
      panel: this.panels.current,
      stop: () => {
        void this.#talk.interrupt();
      },
      switchMode: () => {
        this.panels.mode.next(this);
      },
      talk: this.#talk,
      view: this.view,
    });
    if (isUsed) {
      key.preventDefault();
    }
  }

  /** The first Ctrl+C stops the work, so that nobody loses it by accident. */
  #interrupt(): void {
    if (this.#talk.isWorking && !this.#talk.isStopping) {
      this.view.tell('ctrl+c again leaves');
      void this.#stopAll();
      return;
    }
    this.leave('ends');
  }

  async #stopAll(): Promise<void> {
    const unread = await this.#talk.stop();
    if (!this.#hasLeft) {
      this.view.composer.putBack(unread);
    }
  }

  #tick(): void {
    const { isWorking, transcript } = this.#talk;
    if (this.#wasWorking && !isWorking) {
      void this.#readBranch();
    }
    this.#wasWorking = isWorking;
    this.stage.tick(this.view.tick(this.panels.current?.isAsking ?? false));
    this.panels.tick(this);
    this.stage.report.tick(this.#talk, this.panels.current, this.backend.notifies);
    const { facts } = transcript;
    this.view.showStatus({
      branch: this.#branch,
      facts,
      guests: this.panels.sharing.guests,
      hasIcons: this.backend.hasIcons,
      mode: this.panels.mode.current,
      model: facts.answers ?? this.model.name,
      movesTo: this.#talk.opening?.movesTo,
      name: this.#talk.name.text,
      place: this.#talk.machine.place,
      sandbox: this.panels.sandbox,
    });
  }

  #fit(): void {
    this.#layout.fit();
    this.view.composer.fit(this.#layout.isHigh);
  }

  #showTitle(): void {
    if (this.#hasLeft) {
      return;
    }
    const { folder, version } = this.backend;
    const { name } = this.model;
    const source = name === this.#model.name ? this.#model.source : '';
    this.view.setTitle({ folder, model: source === '' ? name : `${name} with ${source}`, version });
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
