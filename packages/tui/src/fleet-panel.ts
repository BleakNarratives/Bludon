import type { BoxRenderable, KeyEvent } from '@opentui/core';
import type { Fleet, Piece } from '@udon/events';

import type { CommandHost } from './command-host.ts';
import { isForChat } from './commands.ts';
import { readLead } from './fleet-pieces.ts';
import { FleetView, MIN_WIDTH } from './fleet-view.ts';
import { LEAD } from './fleet-watch.ts';
import { createFleetRows, describeCheck, nameCheck } from './fleet-words.ts';
import type { FleetRow } from './fleet-words.ts';
import type { Panel } from './panel.ts';
import type { Theme } from './theme.ts';

const NEWS_TICKS = 24;

/** All agents of a fleet at work, on one screen. */
export class FleetPanel implements Panel {
  public readonly root: BoxRenderable;
  public readonly isForGuests = true;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #context: CommandHost['context'];
  readonly #sharing: CommandHost['panels']['sharing'];
  readonly #talk: CommandHost['talk'];
  readonly #view: FleetView;
  /** What the developer wants to see. Without it, the view follows the work. */
  #wanted: string | undefined;
  #followed = LEAD;
  /** What the developer said to a writer that has not read it. */
  #unread: readonly { readonly name: string; readonly text: string }[] = [];
  #now = 0;
  #news = { at: -NEWS_TICKS, text: '' };

  public constructor(host: CommandHost) {
    this.#context = host.context;
    this.#sharing = host.panels.sharing;
    this.#talk = host.talk;
    this.#view = new FleetView(host, {
      onChoose: (id) => {
        this.#wanted = id;
      },
      onSend: (text) => {
        this.#send(text);
      },
      takeChars: (id) => this.#talk.transcript.fleet.takeChars(id),
    });
    this.root = this.#view.root;
    this.tick();
  }

  get #fleet(): Fleet | undefined {
    return this.#talk.transcript.facts.fleet;
  }

  /** The writer that the developer chose gets the message, and else the lead. */
  get #listener(): string | undefined {
    const fleet = this.#fleet;
    const part = fleet?.parts.find(({ name }) => name === this.#wanted);
    return fleet?.endedAt === null ? part?.name : undefined;
  }

  public focus(): void {
    this.#view.composer.focus();
  }

  public press({ ctrl, name }: KeyEvent): boolean {
    const { composer } = this.#view;
    if (ctrl && name === 'x') {
      void this.#stop();
      return true;
    }
    if (composer.text !== '') {
      if (name === 'escape') {
        composer.text = '';
      }
      return name === 'escape';
    }
    if (name === 'up' || name === 'down') {
      this.#move(name === 'up' ? -1 : 1);
      return true;
    }
    return false;
  }

  public tick(): void {
    const fleet = this.#fleet;
    if (fleet === undefined) {
      return;
    }
    this.#now += 1;
    const rows = this.#createRows(fleet);
    this.#follow(fleet);
    const id = this.#wanted ?? this.#followed;
    const chosen = rows.find((row) => row.id === id) ?? rows[0];
    if (chosen === undefined) {
      return;
    }
    const isWorking = fleet.endedAt === null;
    this.#view.show({
      chosen,
      files: listFiles(fleet, chosen.id),
      fleet,
      input: isWorking ? `Tell ${this.#listener ?? 'the lead'} something` : 'What is next?',
      keys: this.#describeKeys(chosen),
      mood: isWorking ? 'works' : 'calm',
      now: this.#now,
      pieces: this.#read(fleet, chosen),
      rows,
    });
  }

  public repaint(theme: Theme): void {
    this.#view.repaint(theme);
  }

  public close(): void {
    this.#view.close();
  }

  #read(fleet: Fleet, row: FleetRow): readonly Piece[] {
    if (row.id === LEAD) {
      return readLead(this.#talk.transcript.items);
    }
    const check = fleet.checks.find((one) => nameCheck(one) === row.id);
    return check === undefined ? this.#readPart(row) : describeCheck(check, fleet);
  }

  /** What the agent did, and under it what it has not read yet. */
  #readPart({ id, state }: FleetRow): readonly Piece[] {
    const pieces = this.#talk.transcript.fleet.read(id);
    const read = new Set(pieces.filter(({ kind }) => kind === 'developer').map(({ text }) => text));
    this.#unread = this.#unread.filter(
      ({ name, text }) => name !== id || (state === 'works' && !read.has(text)),
    );
    const waiting = this.#unread.filter(({ name }) => name === id);
    return [
      ...pieces,
      ...waiting.map(({ text }) => ({ isOpen: true, kind: 'developer' as const, text })),
    ];
  }

  #createRows(fleet: Fleet): readonly FleetRow[] {
    const { transcript } = this.#talk;
    return createFleetRows({
      fleet,
      live: transcript.live,
      now: Date.now(),
      watch: transcript.fleet,
    });
  }

  /** Looks at the lead while it plans or checks, and else at an agent until it is ready. */
  #follow({ endedAt, parts, stage }: Fleet): void {
    const isBusy = (name: string): boolean =>
      parts.some((part) => part.name === name && part.state === 'works');
    if (endedAt !== null || stage === 'joins' || (stage === 'plans' && parts.length === 0)) {
      this.#followed = LEAD;
    } else if (!isBusy(this.#followed)) {
      this.#followed = parts.find(({ state }) => state === 'works')?.name ?? LEAD;
    }
  }

  #move(steps: number): void {
    const fleet = this.#fleet;
    if (fleet !== undefined) {
      const ids = [LEAD, ...fleet.parts.map(({ name }) => name), ...fleet.checks.map(nameCheck)];
      const index = ids.indexOf(this.#wanted ?? this.#followed);
      this.#wanted = ids.at((index + steps) % ids.length);
    }
  }

  #send(written: string): void {
    const text = this.#sharing.sign(written);
    if (isForChat(written)) {
      this.#tell('Commands work in the chat. Esc goes there.');
      return;
    }
    this.#view.composer.text = '';
    this.#view.composer.flash();
    const name = this.#listener;
    // The developer wants to see that it arrives, and the answer.
    this.#wanted = name ?? LEAD;
    this.#tell(`${name ?? 'the lead'} reads it after its next step`);
    void (name === undefined ? this.#talk.say(text) : this.#sendTo(name, text));
  }

  async #sendTo(name: string, text: string): Promise<void> {
    const message = { name, text };
    this.#unread = [...this.#unread, message];
    const isTold = await this.#talk.ask(async (conversation) => conversation.tellPart(name, text));
    if (isTold !== true) {
      this.#unread = this.#unread.filter((one) => one !== message);
      const { composer } = this.#view;
      composer.text = composer.text === '' ? text : composer.text;
      this.#tell(`${name} works no more, so tell the lead`);
    }
  }

  async #stop(): Promise<void> {
    const name = this.#wanted ?? this.#followed;
    const part = this.#fleet?.parts.find((one) => one.name === name);
    if (part?.state === 'works' || part?.state === 'next') {
      this.#tell(`stops ${name}`);
      await this.#talk.ask(async (conversation) => conversation.stopPart(name));
    }
  }

  #tell(text: string): void {
    this.#news = { at: this.#now, text };
  }

  #describeKeys({ id, name, state }: FleetRow): string {
    if (this.#now - this.#news.at < NEWS_TICKS) {
      return this.#news.text;
    }
    if (this.#view.composer.text !== '') {
      return `enter tells ${this.#listener ?? 'the lead'}`;
    }
    const isPart = this.#fleet?.parts.some((part) => part.name === id) === true;
    const canStop = isPart && (state === 'works' || state === 'next');
    if (this.#context.width < MIN_WIDTH) {
      return `↑ ↓ other agent   ${canStop ? 'ctrl+x stops it   ' : ''}esc chat`;
    }
    const stop = canStop ? `ctrl+x stops ${name}   ` : '';
    return `↑ ↓ chooses who you see and talk to   ${stop}esc opens the chat`;
  }
}

/** The files of a writer, or the parts that a check reads. */
function listFiles({ checks, parts }: Fleet, id: string): readonly string[] {
  const check = checks.find((one) => nameCheck(one) === id);
  if (check !== undefined) {
    return check.parts.length === 0 ? ['reads all parts'] : ['reads', ...check.parts];
  }
  return parts.find(({ name }) => name === id)?.files ?? [];
}
