import type { BoxRenderable, KeyEvent } from '@opentui/core';

import { countAgents, createAgentRows } from './agents-rows.ts';
import { AgentsSteps } from './agents-steps.ts';
import type { AgentsStepsEvents } from './agents-steps.ts';
import { AgentsView } from './agents-view.ts';
import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { isForChat } from './commands.ts';
import { namePlace } from './labels.ts';
import type { Panel } from './panel.ts';
import type { Theme } from './theme.ts';

const REFRESH_MS = 2000;

export interface AgentsPanelOptions {
  /** What the developer has to know first. Empty when there is nothing. */
  readonly news: string;
  readonly onAnswered: AgentsStepsEvents['onAnswered'];
}

/** The home of the agents that work without a screen: all of them, and a box to start one more. */
export class AgentsPanel implements Panel {
  public readonly root: BoxRenderable;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #host: CommandHost;
  readonly #steps: AgentsSteps;
  readonly #view: AgentsView;
  readonly #timer: Timer;
  /** Missing until the first look. */
  #found: readonly EarlierSession[] | undefined;
  /** The tasks whose sessions open now. */
  #starting: readonly string[] = [];

  public constructor(host: CommandHost, { news, onAnswered }: AgentsPanelOptions) {
    this.#host = host;
    this.#view = new AgentsView(host, {
      onOpen: (id) => {
        this.#open(id);
      },
      onSend: (task) => {
        void this.#start(task);
      },
    });
    this.#steps = new AgentsSteps(host, {
      onAnswered,
      onChanged: async () => this.refresh(),
      tell: (text) => {
        // The developer can have gone by now.
        if (!this.#view.isClosed) {
          this.#view.tell(text);
        }
      },
    });
    this.root = this.#view.root;
    this.#timer = setInterval(() => {
      void this.refresh();
    }, REFRESH_MS);
    this.#show();
    this.#view.tell(news);
  }

  get #sessions(): readonly EarlierSession[] {
    return this.#found ?? [];
  }

  public async refresh(): Promise<void> {
    this.#found = await this.#host.backend.listAway();
    this.#show();
  }

  public focus(): void {
    this.#view.composer.focus();
  }

  public press(key: KeyEvent): boolean {
    const { chosen, composer } = this.#view;
    const { name } = key;
    if (this.#steps.press(key, chosen)) {
      return true;
    }
    if (composer.text !== '') {
      if (name === 'escape') {
        composer.text = '';
      }
      return name === 'escape';
    }
    return this.#view.press(name);
  }

  public tick(): void {
    this.#view.tick();
  }

  public repaint(theme: Theme): void {
    this.#view.repaint(theme);
  }

  public close(): void {
    clearInterval(this.#timer);
    this.#view.close();
  }

  /** The developer stays here, and the agent works in the background from its first step on. */
  async #start(task: string): Promise<void> {
    const { backend, model, panels } = this.#host;
    const { composer } = this.#view;
    if (isForChat(task)) {
      this.#view.tell('Commands work in a session. Esc goes there.');
      return;
    }
    composer.text = '';
    composer.flash();
    this.#view.tell('');
    this.#starting = [...this.#starting, task];
    this.#show();
    try {
      await backend.startAway(task, { mode: panels.mode.current, model: model.id });
    } catch (error) {
      if (this.#host.isOpen(this)) {
        composer.text = composer.text === '' ? task : composer.text;
        this.#view.tell(error instanceof Error ? error.message : String(error));
      }
    }
    const index = this.#starting.indexOf(task);
    this.#starting = this.#starting.toSpliced(index, 1);
    await this.refresh();
  }

  /** The session that Esc goes back to. It has a screen, so the others do not count it. */
  #describeOwn(): EarlierSession | undefined {
    const { backend, talk } = this.#host;
    const { isWorking, sessionId: id, transcript } = talk;
    if (id === undefined) {
      return undefined;
    }
    const { isCopy = false, model, sandbox = null } = transcript.facts;
    const first = transcript.items.find((item) => item.kind === 'message')?.text ?? '';
    return {
      folder: backend.folder,
      id,
      isCopy,
      model: model?.id,
      sandbox,
      state: isWorking ? 'works' : 'closed',
      text: '',
      title: talk.name.text || first,
      usedAt: new Date(),
    };
  }

  #open(id: string): void {
    if (id === this.#host.talk.sessionId) {
      this.#host.close();
      return;
    }
    if (this.#sessions.some((session) => session.id === id)) {
      this.#host.close();
      this.#host.leave({ next: id });
    }
  }

  #show(): void {
    // The developer can have gone by now.
    if (this.#view.isClosed) {
      return;
    }
    const { backend, model } = this.#host;
    const { folder, sandbox = null } = backend.newAgents;
    const own = this.#describeOwn();
    const all = own === undefined ? this.#sessions : [own, ...this.#sessions];
    this.#view.show({
      isWorking: this.#starting.length > 0 || all.some(({ state }) => state === 'works'),
      lines: [
        `new agents: ${model.name} · ${namePlace({ sandbox })} · ${folder}`,
        this.#found === undefined
          ? ''
          : countAgents(this.#found, this.#starting.length) ||
            (own === undefined ? 'no agents yet' : 'no other agents'),
      ],
      needsYou: this.#sessions.some(({ state }) => state === 'asks' || state === 'stopped'),
      rows: createAgentRows(this.#sessions, { own, starting: this.#starting }),
      sessions: all,
    });
  }
}
