import type { CliRenderer } from '@opentui/core';
import { signAsGuest } from '@udon/events';

import type { Backend } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { Guest } from './guest.ts';
import type { Panel } from './panel.ts';
import { createSections } from './sections.ts';
import { TextPanel } from './text-panel.ts';
import { isForVisitors } from './visitor.ts';

/** The engine knows it only by these words. */
const SETUP = '/fleet setup';
const SECTIONS = [
  {
    lines: [
      'see all that this screen shows',
      'write messages to the agent of this session',
      'open panels, choose and scroll',
    ],
    title: 'An agent on this computer can then',
  },
  {
    isWarning: true,
    lines: [
      'The agent of this session does what it reads there.',
      'Without a sandbox, that can be any command on your computer.',
    ],
    title: 'What that means',
  },
  {
    lines: [
      'answers to questions of Udon, keys and passwords',
      'what the agents may do without you',
      'leaving, and deleting sessions',
      'Its messages say that an agent wrote them.',
    ],
    title: 'Stays with you',
  },
  {
    lines: ['with /share, or when you leave this session'],
    title: 'It ends',
  },
] as const;

/** They leave this session, or let its agents do more. */
const NOT_FOR_GUESTS: ReadonlySet<CommandName> = new Set([
  'background',
  'exit',
  'mode',
  'new',
  'setup',
]);

/** Lets agents of the developer use this screen, while the developer wants that. */
export class Sharing {
  readonly #backend: Backend;
  readonly #guest: Guest;
  #guests = 0;
  #stop: (() => void) | undefined;

  public constructor(
    renderer: CliRenderer,
    host: Pick<CommandHost, 'backend' | 'talk'>,
    readPanel: () => Panel | undefined,
  ) {
    const { backend } = host;
    this.#backend = backend;
    this.#guest = new Guest({
      isOwner: backend.isForAgent,
      isWorking: () => host.talk.isWorking,
      readPanel,
      renderer,
    });
    if (backend.isForAgent) {
      void this.start();
    }
  }

  /** How many agents use the screen. Nothing when it is not shared. */
  public get guests(): number | undefined {
    return this.#stop === undefined || this.#backend.isForAgent ? undefined : this.#guests;
  }

  /** A command of the developer runs without a question, so a guest cannot run one. */
  public get mayRun(): boolean {
    return !this.#guest.isActing || this.#backend.isForAgent;
  }

  public async start(): Promise<void> {
    this.#stop ??= await this.#backend.share({
      act: async (step, name) => this.#guest.act(step, name),
      onGuests: (count) => {
        this.#guests = count;
      },
      read: async () => this.#guest.read(),
    });
  }

  public stop(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#guests = 0;
  }

  /** The next session is another one, and the developer said yes only to this one. */
  public endSession(): void {
    if (!this.#backend.isForAgent) {
      this.stop();
    }
  }

  /** The message says who wrote it, for the agent of the session and for the record. */
  public sign(message: string): string {
    const isGuest = this.#guest.isActing && !this.#backend.isForAgent && message !== SETUP;
    return isGuest ? signAsGuest(message, this.#guest.name) : message;
  }

  /** Says why who writes now cannot use a command. */
  public refuse(command: CommandName): string | undefined {
    if (this.#backend.visitor !== undefined && !isForVisitors(command)) {
      return `only the developer can use /${command}`;
    }
    const isRefused =
      this.#guest.isActing && !this.#backend.isForAgent && NOT_FOR_GUESTS.has(command);
    return isRefused ? `an agent wrote /${command}, and only you can do that` : undefined;
  }

  /** Asks before it starts. */
  public toggle(host: CommandHost): void {
    if (this.#stop !== undefined) {
      this.endSession();
      host.view.tell('this screen is yours alone again');
      return;
    }
    host.open(
      new TextPanel(host.context, host.theme, {
        content: (context, theme) => createSections(context, theme, SECTIONS),
        keys: 'enter shares   esc closes',
        onEnter: () => {
          host.close();
          void this.#share(host);
        },
        title: 'Share this screen with your agents?',
      }),
    );
  }

  async #share(host: CommandHost): Promise<void> {
    try {
      await this.start();
      host.view.tell('your agents can use this screen now');
    } catch (error) {
      host.view.tell(error instanceof Error ? error.message : String(error));
    }
  }
}
