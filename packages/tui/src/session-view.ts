import type { BoxRenderable, RenderContext } from '@opentui/core';

import { ChatView } from './chat-view.ts';
import type { Title } from './chat-view.ts';
import { CommandMenu, readOwnCommand } from './command-menu.ts';
import type { CommandMenuEvents } from './command-menu.ts';
import { Composer } from './composer.ts';
import type { ComposerEvents } from './composer.ts';
import { chooseFeeling } from './feeling.ts';
import { SideNoteLine } from './side-note-line.ts';
import { StatusLines } from './status-lines.ts';
import type { Standing } from './status-lines.ts';
import type { Talk } from './talk.ts';
import type { Point } from './text.ts';
import type { Mood, Theme } from './theme.ts';

const NEWS_TICKS = 16;
const LONG_AGO = -1000;

export type SessionEvents = Pick<CommandMenuEvents, 'onCommand'> & {
  /** Whoever presses the key now can run a command in the shell. */
  readonly mayRun: () => boolean;
  readonly readDrop: ComposerEvents['readDrop'];
  /** Says in a message who wrote it. */
  readonly sign: (message: string) => string;
};

/** The chat, the message box and the labels of one session. */
export class SessionView {
  public readonly chat: ChatView;
  public readonly composer: Composer;
  readonly #menu: CommandMenu;
  readonly #sideNote: SideNoteLine;
  readonly #status: StatusLines;
  readonly #onCommand: SessionEvents['onCommand'];
  #talk: Talk;
  #now = 0;
  #mouse: Point | undefined;
  #tickledAt = LONG_AGO;
  #touchedAt = 0;
  #turnEndedAt = LONG_AGO;
  #wasWorking = false;
  #news = { at: LONG_AGO, text: '' };

  public constructor(
    context: RenderContext,
    theme: Theme,
    { mayRun, onCommand, readDrop, sign, talk }: SessionEvents & { readonly talk: Talk },
  ) {
    this.#talk = talk;
    this.#onCommand = onCommand;
    this.chat = new ChatView(context, theme, talk.transcript);
    this.composer = new Composer(context, theme, {
      onChange: (text) => {
        this.#menu.show(text);
      },
      onSend: (text, typed) => {
        this.composer.text = '';
        if (this.#menu.run(typed)) {
          return;
        }
        const { visitor } = this.#talk;
        if (visitor !== undefined) {
          void this.#sayAsGuest(typed, visitor);
          return;
        }
        const command = readOwnCommand(typed);
        if (command !== undefined && !mayRun()) {
          this.tell('an agent wrote a command, and only you can run one here');
          return;
        }
        this.composer.flash();
        this.chat.scrollToEnd();
        void (command === undefined ? this.#talk.say(sign(text)) : this.#talk.turns.run(command));
      },
      readDrop,
    });
    this.#menu = new CommandMenu(context, theme, {
      onCommand,
      onWrite: (text) => {
        this.composer.text = text;
      },
    });
    this.#sideNote = new SideNoteLine(context, theme, () => {
      this.openSideNote();
    });
    this.#status = new StatusLines(context, theme, onCommand);
  }

  public get children(): readonly BoxRenderable[] {
    return [
      this.chat.root,
      this.#sideNote.root,
      this.#menu.root,
      this.composer.root,
      this.#status.root,
    ];
  }

  public get isMenuOpen(): boolean {
    return this.#menu.isOpen;
  }

  public open(talk: Talk): void {
    this.#talk = talk;
    this.#turnEndedAt = LONG_AGO;
    this.chat.open(talk.transcript);
  }

  public repaint(theme: Theme): void {
    this.chat.repaint(theme);
    this.composer.repaint(theme);
    this.#menu.repaint(theme);
    this.#sideNote.repaint(theme);
    this.#status.repaint(theme);
  }

  public setTitle(title: Title): void {
    this.chat.setTitle(title);
  }

  public showStatus(standing: Standing): void {
    this.#status.show(standing);
  }

  /** Shows a short message on the edge of the message box. */
  public tell(text: string): void {
    this.#news = { at: this.#now, text };
  }

  /** The eyes follow the mouse, and a sleeping bowl wakes up. */
  public look(mouse: Point): void {
    this.#mouse = mouse;
    this.#touchedAt = this.#now;
  }

  /** While the developer types, the eyes follow the cursor. */
  public type(): void {
    this.#mouse = undefined;
    this.#touchedAt = this.#now;
  }

  public click(point: Point): void {
    this.look(point);
    if (this.chat.isOnBowl(point)) {
      this.#tickledAt = this.#now;
    }
  }

  public openSideNote(): void {
    this.#onCommand('note');
  }

  /** The box keeps its keys while it has text. Gives false then. */
  public goToAgents(): boolean {
    if (this.composer.text !== '') {
      return false;
    }
    this.#onCommand('agents');
    return true;
  }

  /** Puts the suggested message into the empty box. Gives false when there is nothing to put. */
  public takeSuggestion(): boolean {
    const { isWorking, suggestion } = this.#talk;
    if (this.composer.text !== '' || isWorking || suggestion === '') {
      return false;
    }
    this.composer.text = suggestion;
    return true;
  }

  /** Gives true when the menu used the key. */
  public pressMenu(name: string): boolean {
    return this.#menu.press(name);
  }

  public tick(isAsking: boolean): Mood {
    this.#now += 1;
    const { isNew, isWorking, opening, suggestion, transcript } = this.#talk;
    if (this.#wasWorking && !isWorking) {
      this.#turnEndedAt = this.#now;
    }
    this.#wasWorking = isWorking;
    const since = {
      tickle: this.#now - this.#tickledAt,
      touch: this.#now - this.#touchedAt,
      turnEnd: this.#now - this.#turnEndedAt,
    };
    const feeling = chooseFeeling({ isAsking, isWorking, since, transcript });
    const mood = chooseMood(isAsking, isWorking || opening !== undefined);
    this.chat.tick(feeling, this.#now, this.#mouse ?? this.composer.caret);
    this.#sideNote.show(transcript.facts.sideNote);
    this.chat.tickLive(isWorking, opening, this.#now);
    this.composer.tick({
      face: this.chat.drawSmallFace(feeling, this.#now),
      isNew,
      mood,
      news: this.#now - this.#news.at < NEWS_TICKS ? this.#news.text : '',
      now: this.#now,
      runsCommand: this.isMenuOpen || readOwnCommand(this.composer.text) !== undefined,
      suggestion,
    });
    return mood;
  }

  async #sayAsGuest(text: string, { mayWrite }: NonNullable<Talk['visitor']>): Promise<void> {
    if (!mayWrite) {
      this.tell('you can watch here, and not write');
      return;
    }
    if (await this.#talk.sayAsGuest(text)) {
      this.tell('sent. The agent reads it after its step');
    } else {
      this.composer.text = text;
    }
  }
}

function chooseMood(isAsking: boolean, isWorking: boolean): Mood {
  if (isAsking) {
    return 'asks';
  }
  return isWorking ? 'works' : 'calm';
}
