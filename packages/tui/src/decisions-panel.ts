import { BoxRenderable, InputRenderable } from '@opentui/core';
import type { KeyEvent, RenderContext } from '@opentui/core';
import type { Decision } from '@udon/events';

import { findOpen, sortDecisions } from './decision-words.ts';
import { DecisionsView } from './decisions-view.ts';
import type { Panel } from './panel.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';

const KEYS = {
  changes: '↑↓ decision  s stops the change  esc back',
  list: '↑↓ decision  ←→ way  enter takes it  w own words  a keeps green  esc back',
  none: 'esc back',
  write: 'enter sends it  esc back',
} as const;
const TOO_SMALL = 'Everybody gets this one. Make the window larger, so that you see all of it.';
const NEWS_TICKS = 32;
const INPUT = { bottom: 3, ground: 0.14, side: 3 } as const;

export interface DecisionsEvents {
  readonly read: () => readonly Decision[];
  readonly onKeep: (ids: readonly string[]) => void;
  /** The agent goes another way. */
  readonly onChange: (id: string, way: string) => void;
  readonly onStop: () => void;
  /** Says why nothing can change now. Gives nothing when it can. */
  readonly findObstacle: () => string | undefined;
}

/** What the agent decided without the developer, and the answers to it. */
export class DecisionsPanel implements Panel {
  public readonly root: BoxRenderable;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #events: DecisionsEvents;
  readonly #input: InputRenderable;
  readonly #view: DecisionsView;
  /** The order stays while the panel is open, so nothing jumps away under the cursor. */
  readonly #order: string[];
  #chosen: string | undefined;
  #way = 0;
  #news = '';
  #newsTicks = 0;

  public constructor(context: RenderContext, theme: Theme, events: DecisionsEvents) {
    this.#events = events;
    const decisions = events.read();
    const sorted = sortDecisions(decisions);
    this.#order = [...findOpen(sorted), ...sorted.filter(({ state }) => state !== 'open')].map(
      ({ id }) => id,
    );
    this.root = new BoxRenderable(context, { height: '100%', width: '100%' });
    this.#view = new DecisionsView(context, theme);
    this.#input = new InputRenderable(context, {
      bottom: INPUT.bottom,
      left: INPUT.side,
      placeholder: 'Say how you want it',
      position: 'absolute',
      right: INPUT.side,
      visible: false,
    });
    this.root.add(this.#view);
    this.root.add(this.#input);
    this.#choose(this.#order[0]);
    this.repaint(theme);
  }

  get #decisions(): readonly Decision[] {
    const all = this.#events.read();
    for (const { id } of all) {
      if (!this.#order.includes(id)) {
        this.#order.push(id);
      }
    }
    return this.#order.flatMap((id) => all.find((one) => one.id === id) ?? []);
  }

  get #current(): Decision | undefined {
    return this.#decisions.find(({ id }) => id === this.#chosen);
  }

  public press(key: KeyEvent): boolean {
    if (this.#input.visible) {
      return this.#pressWriting(key.name);
    }
    this.#newsTicks = 0;
    if (key.name === 'escape') {
      return false;
    }
    const current = this.#current;
    if (current !== undefined) {
      this.#pressList(key.name, current);
      this.#show();
    }
    return true;
  }

  public tick(): void {
    this.#newsTicks = Math.max(0, this.#newsTicks - 1);
    this.#show();
    this.#view.tick();
  }

  public repaint(theme: Theme): void {
    this.#input.backgroundColor = tintOf(theme, INPUT.ground, 'info');
    this.#input.focusedBackgroundColor = tintOf(theme, INPUT.ground, 'info');
    this.#input.textColor = inkOf(theme);
    this.#input.focusedTextColor = inkOf(theme);
    this.#input.placeholderColor = inkOf(theme, STRENGTH.faint);
    this.#view.repaint(theme);
    this.#show();
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  #pressWriting(name: string): boolean {
    if (name !== 'escape' && name !== 'return') {
      return false;
    }
    const text = this.#input.value.trim();
    const current = this.#current;
    this.#input.visible = false;
    this.#input.blur();
    if (name === 'return' && text !== '' && current !== undefined) {
      this.#change(current, text);
    }
    this.#show();
    return true;
  }

  #pressList(name: string, current: Decision): void {
    switch (name) {
      case 'up':
      case 'down': {
        this.#move(name === 'up' ? -1 : 1);
        break;
      }
      case 'left':
      case 'right': {
        const { length } = current.ways;
        this.#way = (this.#way + (name === 'left' ? -1 : 1) + length) % length;
        break;
      }
      case 'return': {
        this.#take(current);
        break;
      }
      case 'w': {
        this.#write(current);
        break;
      }
      case 'a': {
        this.#keepGreen();
        break;
      }
      case 's': {
        this.#events.onStop();
        break;
      }
      default:
    }
  }

  #take(current: Decision): void {
    if (this.#way !== current.at) {
      if (current.memory?.scope === 'company' && !this.#view.showsAllOf(current)) {
        this.#tell(TOO_SMALL);
        return;
      }
      this.#change(current, current.ways[this.#way] ?? '');
      return;
    }
    if (current.state === 'open') {
      this.#events.onKeep([current.id]);
      this.#goOn(current.id);
    }
  }

  #change(current: Decision, way: string): void {
    const obstacle = this.#findObstacle(current);
    if (obstacle === undefined) {
      this.#events.onChange(current.id, way);
    } else {
      this.#tell(obstacle);
    }
  }

  #findObstacle({ state }: Decision): string | undefined {
    return state === 'changes' ? 'The agent changes this one now.' : this.#events.findObstacle();
  }

  #write(current: Decision): void {
    const obstacle = this.#findObstacle(current);
    if (obstacle !== undefined) {
      this.#tell(obstacle);
      return;
    }
    this.#input.value = '';
    this.#input.visible = true;
    this.#input.focus();
  }

  /** The others need a look, one at a time. */
  #keepGreen(): void {
    const green = findOpen(this.#decisions).filter(({ basis }) => basis === 'tried');
    if (green.length === 0) {
      this.#tell('No green ones wait. The others need a look.');
      return;
    }
    this.#events.onKeep(green.map(({ id }) => id));
    this.#tell('You keep what the agent tried.');
    if (green.some(({ id }) => id === this.#chosen)) {
      this.#goOn(this.#chosen);
    }
  }

  /** Goes to the next one that waits. The answers of this moment do not stand in the list yet. */
  #goOn(answered: string | undefined): void {
    const waiting = findOpen(this.#decisions).filter(({ id }) => id !== answered);
    const from = this.#order.indexOf(answered ?? '');
    const next = waiting.find(({ id }) => this.#order.indexOf(id) > from) ?? waiting[0];
    if (next !== undefined) {
      this.#choose(next.id);
    }
  }

  #move(steps: number): void {
    const { length } = this.#order;
    const at = this.#order.indexOf(this.#chosen ?? '');
    this.#choose(this.#order[(at + steps + length) % length]);
  }

  #choose(id: string | undefined): void {
    this.#chosen = id;
    this.#way = this.#current?.at ?? 0;
  }

  #tell(news: string): void {
    this.#news = news;
    this.#newsTicks = NEWS_TICKS;
  }

  #show(): void {
    const decisions = this.#decisions;
    // The first one can come while the panel is open.
    this.#chosen ??= decisions[0]?.id;
    const index = decisions.findIndex(({ id }) => id === this.#chosen);
    const isChanging = decisions.some(({ state }) => state === 'changes');
    const some = isChanging ? KEYS.changes : KEYS.list;
    const keys = decisions.length === 0 ? KEYS.none : some;
    const help = this.#input.visible ? KEYS.write : keys;
    const foot = this.#newsTicks > 0 ? this.#news : help;
    this.#view.show({ decisions, foot, index, way: this.#way });
  }
}
