import { BoxRenderable, TextRenderable } from '@opentui/core';

import { describeKeys, describeQuestion } from './agents-rows.ts';
import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { Composer } from './composer.ts';
import { List } from './list.ts';
import type { Row } from './list.ts';
import { Logo } from './logo.ts';
import { SessionPreview } from './session-preview.ts';
import { cut, toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

/** Below this, only the list fits. */
const MIN_WIDTH = 100;
const LIST_WIDTH = '46%';
const PADDING = 4;
const GAP = 2;
const MAX_NEWS = 300;
const HELP =
  'Each task gets an agent of its own. It works in the background, and you find it here.';

export interface AgentsState {
  /** What stands next to the logo. */
  readonly lines: readonly string[];
  readonly rows: readonly Row[];
  readonly sessions: readonly EarlierSession[];
  readonly isWorking: boolean;
  readonly needsYou: boolean;
}

export interface AgentsEvents {
  readonly onOpen: (id: string) => void;
  readonly onSend: (task: string) => void;
}

/** The logo, the agents with the end of the chosen one, and the box for a new task. */
export class AgentsView {
  public readonly root: BoxRenderable;
  public readonly composer: Composer;
  readonly #host: CommandHost;
  readonly #logo: Logo;
  readonly #middle: BoxRenderable;
  readonly #list: List;
  readonly #preview: SessionPreview;
  readonly #news: TextRenderable;
  #theme: Theme;
  #state: AgentsState = { isWorking: false, lines: [], needsYou: false, rows: [], sessions: [] };
  #problem = '';
  #now = 0;

  public constructor(host: CommandHost, { onOpen, onSend }: AgentsEvents) {
    const { context, theme } = host;
    this.#host = host;
    this.#theme = theme;
    this.root = new BoxRenderable(context, {
      height: '100%',
      paddingBottom: 1,
      paddingLeft: PADDING,
      paddingRight: PADDING,
      paddingTop: 1,
      width: '100%',
    });
    this.#logo = new Logo(context, theme);
    this.#list = new List(context, theme, {
      onChoose: ({ id }) => {
        onOpen(id);
      },
      onMove: () => {
        this.#look();
        this.tell('');
      },
    });
    this.#list.empty = '';
    this.#preview = new SessionPreview(context, theme, host.backend.readHistory);
    this.#middle = this.#createMiddle();
    this.#news = new TextRenderable(context, { flexShrink: 0, marginBottom: 1, width: '100%' });
    this.composer = new Composer(context, theme, {
      onChange: () => {
        // The next tick shows what the keys do now.
      },
      onSend,
      readDrop: host.backend.readDrop,
    });
    for (const part of [this.#logo.root, this.#middle, this.#news, this.composer.root]) {
      this.root.add(part);
    }
    this.tell('');
  }

  public get chosen(): EarlierSession | undefined {
    const id = this.#list.chosen?.id;
    return this.#state.sessions.find((one) => one.id === id);
  }

  public get isClosed(): boolean {
    return this.root.isDestroyed;
  }

  public show(state: AgentsState): void {
    this.#state = state;
    this.#logo.setText(this.#host.backend.version, state.lines);
    this.#list.show(state.rows, this.#list.chosen?.id);
    this.#look();
    this.tell(this.#problem);
  }

  /** Says what went wrong. Without a problem, it shows the question of the agent, or helps the developer to start. */
  public tell(problem: string): void {
    this.#problem = problem;
    const news = problem || describeQuestion(this.chosen);
    const help = this.#state.rows.length === 0 ? HELP : '';
    this.#news.visible = news !== '' || help !== '';
    this.#news.content = toStyledText([
      news === ''
        ? { color: inkOf(this.#theme, STRENGTH.quiet), text: help }
        : { color: inkOf(this.#theme, STRENGTH.full, 'asks'), text: cut(news, MAX_NEWS) },
    ]);
  }

  /** The keys for the list. Gives false when it does not use the key. */
  public press(name: string): boolean {
    switch (name) {
      case 'up':
      case 'down': {
        this.#list.move(name === 'up' ? -1 : 1);
        return true;
      }
      case 'return':
      case 'right': {
        this.#list.accept();
        return true;
      }
      default: {
        return false;
      }
    }
  }

  public tick(): void {
    this.#now += 1;
    const { isWorking, needsYou } = this.#state;
    this.#list.tick(this.#now);
    const busy = isWorking ? 'works' : 'calm';
    this.#logo.face.tick(needsYou ? 'asks' : busy, this.#now, this.composer.caret);
    this.composer.tick({
      face: '',
      input: 'Describe a task for a new agent',
      isNew: true,
      mood: busy,
      news: this.#describeKeys(),
      now: this.#now,
      runsCommand: false,
      suggestion: '',
    });
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#logo.repaint(theme);
    this.#list.repaint(theme);
    this.#preview.repaint(theme);
    this.composer.repaint(theme);
    this.tell(this.#problem);
  }

  public close(): void {
    this.#preview.close();
    this.root.destroyRecursively();
  }

  #describeKeys(): string {
    if (this.composer.text !== '') {
      return 'enter starts it';
    }
    const esc = this.#host.talk.isNew ? 'esc opens a chat' : 'esc goes back';
    if (this.#state.rows.length === 0) {
      return esc;
    }
    return `${describeKeys(this.chosen)}   ${esc}`;
  }

  #createMiddle(): BoxRenderable {
    const { context } = this.#host;
    const middle = new BoxRenderable(context, {
      columnGap: GAP,
      flexDirection: 'row',
      flexGrow: 1,
      flexShrink: 1,
      marginBottom: 1,
      marginTop: 1,
      width: '100%',
    });
    const hasPreview = context.width >= MIN_WIDTH;
    const left = new BoxRenderable(context, {
      flexShrink: 0,
      height: '100%',
      width: hasPreview ? LIST_WIDTH : '100%',
    });
    left.add(this.#list);
    middle.add(left);
    middle.add(this.#preview.root);
    this.#preview.root.visible = false;
    return middle;
  }

  #look(): void {
    const session = this.chosen;
    this.#preview.root.visible = session !== undefined && this.#host.context.width >= MIN_WIDTH;
    if (session === undefined) {
      this.#preview.empty();
    } else if (this.#preview.root.visible) {
      void this.#preview.show(session);
    }
  }
}
