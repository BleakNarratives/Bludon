import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { Fleet, Piece } from '@udon/events';

import type { CommandHost } from './command-host.ts';
import { Composer } from './composer.ts';
import { FleetList } from './fleet-list.ts';
import type { FleetListEvents } from './fleet-list.ts';
import { FleetLive } from './fleet-live.ts';
import { countParts } from './fleet-words.ts';
import type { FleetRow } from './fleet-words.ts';
import { Logo } from './logo.ts';
import { cut, toLine, toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Mood, Theme } from './theme.ts';

/** Below this, what one agent writes goes under the list and not next to it. */
export const MIN_WIDTH = 100;
/** Below this, only the agents fit. */
const MIN_STACK_HEIGHT = 20;
/** On a narrow screen, the list gets at most this part of the height. */
const LIST_PART = 0.4;
const ROWS_IN_AGENT = 2;
/** Below this, the bowl takes too many rows. */
const MIN_HEIGHT = 30;
const LIST_WIDTH = '46%';
const PADDING = 4;
const GAP = 2;
/** What stands next to the bowl gets this part of the screen. */
const TITLE_PART = 0.6;

export interface FleetState {
  readonly chosen: FleetRow;
  readonly files: readonly string[];
  /** Who gets the next message. */
  readonly input: string;
  /** What the keys do now. */
  readonly keys: string;
  readonly mood: Mood;
  readonly now: number;
  readonly pieces: readonly Piece[];
  readonly fleet: Fleet;
  readonly rows: readonly FleetRow[];
}

export interface FleetViewEvents extends FleetListEvents {
  readonly onSend: (text: string) => void;
}

/** The bowl with a noodle for each agent, what one agent writes now, and a box to talk to them. */
export class FleetView {
  public readonly root: BoxRenderable;
  public readonly composer: Composer;
  readonly #host: CommandHost;
  readonly #logo: Logo;
  /** Takes the place of the bowl on a low screen. */
  readonly #title: TextRenderable;
  readonly #middle: BoxRenderable;
  readonly #left: BoxRenderable;
  readonly #list: FleetList;
  readonly #live: FleetLive;
  #theme: Theme;

  public constructor(host: CommandHost, { onSend, ...events }: FleetViewEvents) {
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
    this.#title = new TextRenderable(context, { flexShrink: 0, marginBottom: 1, width: '100%' });
    this.#list = new FleetList(context, theme, events);
    this.#live = new FleetLive(context, theme);
    this.#middle = new BoxRenderable(context, {
      columnGap: GAP,
      flexDirection: 'row',
      flexGrow: 1,
      flexShrink: 1,
      marginBottom: 1,
      rowGap: 1,
      width: '100%',
    });
    this.#left = new BoxRenderable(context, { flexShrink: 0 });
    this.#left.add(this.#list);
    this.#middle.add(this.#left);
    this.#middle.add(this.#live);
    this.composer = new Composer(context, theme, {
      onChange: () => {
        // The next tick shows what the keys do now.
      },
      onSend,
      readDrop: host.backend.readDrop,
    });
    for (const part of [this.#logo.root, this.#title, this.#middle, this.composer.root]) {
      this.root.add(part);
    }
    this.#fit(1);
  }

  public show(state: FleetState): void {
    const { chosen, files, input, keys, mood, now, pieces, fleet, rows } = state;
    this.#fit(rows.length);
    this.#list.show(rows, chosen.id, now);
    this.#live.show({ files, now, pieces, row: chosen });
    this.#logo.face.tick(chooseFace(fleet), now, this.composer.caret);
    this.#showTitle(fleet);
    this.composer.tick({
      face: '',
      input,
      isNew: false,
      mood,
      news: keys,
      now,
      runsCommand: false,
      suggestion: '',
    });
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    for (const part of [this.#logo, this.#list, this.#live, this.composer]) {
      part.repaint(theme);
    }
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  #showTitle(fleet: Fleet): void {
    const { width } = this.#host.context;
    const request = cut(toLine(fleet.request), Math.floor(width * TITLE_PART));
    const count = countParts(fleet);
    const parts = count === '' ? '' : `${count}   written by ${fleet.model}`;
    this.#logo.setText(this.#host.backend.version, [request, parts]);
    this.#title.content = toStyledText([
      { color: inkOf(this.#theme), isBold: true, text: request },
      { color: inkOf(this.#theme, STRENGTH.quiet), text: `  ${count}` },
    ]);
  }

  /** The terminal can change its size at any time. */
  #fit(agents: number): void {
    const { height, width } = this.#host.context;
    const isWide = width >= MIN_WIDTH;
    const isStacked = !isWide && height >= MIN_STACK_HEIGHT;
    const most = Math.floor(height * LIST_PART);
    const listHeight = agents * ROWS_IN_AGENT > most ? agents : agents * ROWS_IN_AGENT;
    this.#middle.flexDirection = isWide ? 'row' : 'column';
    this.#left.width = isWide ? LIST_WIDTH : '100%';
    this.#left.height = isStacked ? Math.min(most, listHeight) : '100%';
    this.#live.visible = isWide || isStacked;
    this.#live.height = isWide ? '100%' : 'auto';
    const hasBowl = height >= MIN_HEIGHT && isWide;
    this.#logo.root.visible = hasBowl;
    this.#title.visible = !hasBowl;
  }
}

function chooseFace({ endedAt, parts }: Fleet): 'happy' | 'sad' | 'works' {
  if (endedAt === null) {
    return 'works';
  }
  return parts.every(({ state }) => state === 'done') ? 'happy' : 'sad';
}
