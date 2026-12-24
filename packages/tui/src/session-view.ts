import { BoxRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { ChatView } from './chat-view.ts';
import type { Title } from './chat-view.ts';
import { findCommands, readCommand } from './commands.ts';
import type { CommandName } from './commands.ts';
import { Composer } from './composer.ts';
import { chooseFeeling } from './feeling.ts';
import { List } from './list.ts';
import { StatusLines } from './status-lines.ts';
import type { Standing } from './status-lines.ts';
import type { Talk } from './talk.ts';
import type { Point } from './text.ts';
import type { Mood, Theme } from './theme.ts';

const NEWS_TICKS = 16;
const LONG_AGO = -1000;

export interface SessionEvents {
  readonly onCommand: (command: CommandName) => void;
}

/** The chat, the message box and the labels of one session. */
export class SessionView {
  public readonly chat: ChatView;
  public readonly composer: Composer;
  readonly #menu: List;
  readonly #menuBox: BoxRenderable;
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
    { onCommand, talk }: SessionEvents & { readonly talk: Talk },
  ) {
    this.#talk = talk;
    this.#onCommand = onCommand;
    this.chat = new ChatView(context, theme, talk.transcript);
    this.composer = new Composer(context, theme, {
      onChange: (text) => {
        this.#showMenu(text);
      },
      onSend: (text) => {
        this.composer.text = '';
        const command = readCommand(text);
        if (command !== undefined) {
          onCommand(command.name);
          return;
        }
        this.composer.flash();
        this.chat.scrollToEnd();
        void this.#talk.say(text);
      },
    });
    this.#menu = new List(context, theme, {
      onChoose: ({ id }) => {
        this.composer.text = '';
        const command = readCommand(`/${id}`);
        if (command !== undefined) {
          onCommand(command.name);
        }
      },
    });
    this.#menuBox = new BoxRenderable(context, { flexShrink: 0, visible: false, width: '100%' });
    this.#menuBox.add(this.#menu);
    this.#status = new StatusLines(context, theme, onCommand);
  }

  public get children(): readonly BoxRenderable[] {
    return [this.chat.root, this.#menuBox, this.composer.root, this.#status.root];
  }

  public get isMenuOpen(): boolean {
    return this.#menuBox.visible;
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
    if (!this.isMenuOpen) {
      return false;
    }
    switch (name) {
      case 'up':
      case 'down': {
        this.#menu.move(name === 'up' ? -1 : 1);
        return true;
      }
      case 'tab': {
        this.composer.text = `/${this.#menu.chosen?.id ?? ''}`;
        return true;
      }
      case 'escape': {
        this.composer.text = '';
        return true;
      }
      case 'return': {
        this.#menu.accept();
        return true;
      }
      default: {
        return false;
      }
    }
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
    this.chat.tickLive(isWorking, opening, this.#now);
    this.composer.tick({
      face: this.chat.drawSmallFace(feeling, this.#now),
      isNew,
      mood,
      news: this.#now - this.#news.at < NEWS_TICKS ? this.#news.text : '',
      now: this.#now,
      runsCommand: this.isMenuOpen,
      suggestion,
    });
    return mood;
  }

  #showMenu(text: string): void {
    const commands = findCommands(text);
    this.#menuBox.visible = commands !== undefined;
    this.#menuBox.height = Math.max(1, commands?.length ?? 0);
    this.#menu.show(
      (commands ?? []).map(({ hint, name }) => ({ detail: hint, id: name, text: `/${name}` })),
    );
  }
}

function chooseMood(isAsking: boolean, isWorking: boolean): Mood {
  if (isAsking) {
    return 'asks';
  }
  return isWorking ? 'works' : 'calm';
}
