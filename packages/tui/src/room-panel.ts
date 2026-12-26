import type { BoxRenderable, KeyEvent } from '@opentui/core';
import type { Piece, Room } from '@udon/events';

import type { CommandHost } from './command-host.ts';
import { findCommands } from './commands.ts';
import type { Panel } from './panel.ts';
import { readLead } from './room-pieces.ts';
import { MIN_WIDTH, RoomView } from './room-view.ts';
import { LEAD } from './room-watch.ts';
import { createRoomRows, describeCheck, nameCheck } from './room-words.ts';
import type { RoomRow } from './room-words.ts';
import type { Theme } from './theme.ts';

const NEWS_TICKS = 24;

/** All agents of a room at work, on one screen. */
export class RoomPanel implements Panel {
  public readonly root: BoxRenderable;
  public readonly isForGuests = true;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #context: CommandHost['context'];
  readonly #sharing: CommandHost['panels']['sharing'];
  readonly #talk: CommandHost['talk'];
  readonly #view: RoomView;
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
    this.#view = new RoomView(host, {
      onChoose: (id) => {
        this.#wanted = id;
      },
      onSend: (text) => {
        this.#send(text);
      },
      takeChars: (id) => this.#talk.transcript.room.takeChars(id),
    });
    this.root = this.#view.root;
    this.tick();
  }

  get #room(): Room | undefined {
    return this.#talk.transcript.facts.room;
  }

  /** The writer that the developer chose gets the message, and else the lead. */
  get #listener(): string | undefined {
    const room = this.#room;
    const part = room?.parts.find(({ name }) => name === this.#wanted);
    return room?.endedAt === null ? part?.name : undefined;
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
    const room = this.#room;
    if (room === undefined) {
      return;
    }
    this.#now += 1;
    const rows = this.#createRows(room);
    this.#follow(room);
    const id = this.#wanted ?? this.#followed;
    const chosen = rows.find((row) => row.id === id) ?? rows[0];
    if (chosen === undefined) {
      return;
    }
    const isWorking = room.endedAt === null;
    this.#view.show({
      chosen,
      files: listFiles(room, chosen.id),
      input: isWorking ? `Tell ${this.#listener ?? 'the lead'} something` : 'What is next?',
      keys: this.#describeKeys(chosen),
      mood: isWorking ? 'works' : 'calm',
      now: this.#now,
      pieces: this.#read(room, chosen),
      room,
      rows,
    });
  }

  public repaint(theme: Theme): void {
    this.#view.repaint(theme);
  }

  public close(): void {
    this.#view.close();
  }

  #read(room: Room, row: RoomRow): readonly Piece[] {
    if (row.id === LEAD) {
      return readLead(this.#talk.transcript.items);
    }
    const check = room.checks.find((one) => nameCheck(one) === row.id);
    return check === undefined ? this.#readPart(row) : describeCheck(check, room);
  }

  /** What the agent did, and under it what it has not read yet. */
  #readPart({ id, state }: RoomRow): readonly Piece[] {
    const pieces = this.#talk.transcript.room.read(id);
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

  #createRows(room: Room): readonly RoomRow[] {
    const { transcript } = this.#talk;
    return createRoomRows({
      live: transcript.live,
      now: Date.now(),
      room,
      watch: transcript.room,
    });
  }

  /** Looks at the lead while it plans or checks, and else at an agent until it is ready. */
  #follow({ endedAt, parts, stage }: Room): void {
    const isBusy = (name: string): boolean =>
      parts.some((part) => part.name === name && part.state === 'works');
    if (endedAt !== null || stage === 'joins' || (stage === 'plans' && parts.length === 0)) {
      this.#followed = LEAD;
    } else if (!isBusy(this.#followed)) {
      this.#followed = parts.find(({ state }) => state === 'works')?.name ?? LEAD;
    }
  }

  #move(steps: number): void {
    const room = this.#room;
    if (room !== undefined) {
      const ids = [LEAD, ...room.parts.map(({ name }) => name), ...room.checks.map(nameCheck)];
      const index = ids.indexOf(this.#wanted ?? this.#followed);
      this.#wanted = ids.at((index + steps) % ids.length);
    }
  }

  #send(written: string): void {
    const text = this.#sharing.sign(written);
    if (findCommands(written) !== undefined) {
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
    const part = this.#room?.parts.find((one) => one.name === name);
    if (part?.state === 'works' || part?.state === 'next') {
      this.#tell(`stops ${name}`);
      await this.#talk.ask(async (conversation) => conversation.stopPart(name));
    }
  }

  #tell(text: string): void {
    this.#news = { at: this.#now, text };
  }

  #describeKeys({ id, name, state }: RoomRow): string {
    if (this.#now - this.#news.at < NEWS_TICKS) {
      return this.#news.text;
    }
    if (this.#view.composer.text !== '') {
      return `enter tells ${this.#listener ?? 'the lead'}`;
    }
    const isPart = this.#room?.parts.some((part) => part.name === id) === true;
    const canStop = isPart && (state === 'works' || state === 'next');
    if (this.#context.width < MIN_WIDTH) {
      return `↑ ↓ other agent   ${canStop ? 'ctrl+x stops it   ' : ''}esc chat`;
    }
    const stop = canStop ? `ctrl+x stops ${name}   ` : '';
    return `↑ ↓ chooses who you see and talk to   ${stop}esc opens the chat`;
  }
}

/** The files of a writer, or the parts that a check reads. */
function listFiles({ checks, parts }: Room, id: string): readonly string[] {
  const check = checks.find((one) => nameCheck(one) === id);
  if (check !== undefined) {
    return check.parts.length === 0 ? ['reads all parts'] : ['reads', ...check.parts];
  }
  return parts.find(({ name }) => name === id)?.files ?? [];
}
