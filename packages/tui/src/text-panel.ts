import { ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { createDetail } from './action-view.ts';
import { countChanges, readDiff } from './actions.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { Panel } from './panel.ts';
import { toLine, toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';
import type { Item } from './transcript.ts';

const LINE_WIDTH = 8;
const KEYS = [
  ['/', 'all commands'],
  ['!', 'run a command yourself, for example !git status'],
  ['enter', 'send, also while Udon works'],
  ['shift+enter', 'new line, also with ctrl+j'],
  ['esc', 'stop Udon, or close a panel'],
  ['tab', 'complete a command'],
  ['shift+tab', 'change what agents may do without you'],
  ['ctrl+n', 'read what you may have missed'],
  ['ctrl+g', 'say yes to a flow that waits'],
  ['↑ ↓', 'scroll, the mouse wheel too'],
  ['click', 'open the details of a line'],
  ['mouse', 'select text to copy it'],
  ['ctrl+c', 'leave'],
] as const;
const KEY_WIDTH = 13;
const PAGE = 10;
const STEPS: ReadonlyMap<string, number> = new Map([
  ['down', 1],
  ['pagedown', PAGE],
  ['pageup', -PAGE],
  ['up', -1],
]);

export type Content = (context: RenderContext, theme: Theme) => readonly Renderable[];

export interface TextPanelOptions {
  readonly content: Content;
  readonly title: string;
  readonly keys?: string;
  /** With this, the panel asks. It takes the keys, and enter says yes. */
  readonly onEnter?: () => void;
  /** Another key than enter, for a panel that opens by itself. */
  readonly isYes?: (key: KeyEvent) => boolean;
  /** Esc says no. Another panel in its place is no answer. */
  readonly onEsc?: () => void;
}

/** A panel that shows something. The developer can write while it is open, unless it asks. */
export class TextPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys: boolean;
  public readonly isAsking: boolean;
  public readonly isForGuests: boolean;
  readonly #onEnter: (() => void) | undefined;
  readonly #isYes: (key: KeyEvent) => boolean;
  readonly #onEsc: (() => void) | undefined;
  readonly #context: RenderContext;
  readonly #frame: Frame;
  readonly #box: ScrollBoxRenderable;
  readonly #createContent: Content;

  public constructor(
    context: RenderContext,
    theme: Theme,
    { content, isYes = isEnter, onEnter, onEsc, ...text }: TextPanelOptions,
  ) {
    this.#context = context;
    this.#createContent = content;
    this.#isYes = isYes;
    this.#onEnter = onEnter;
    this.#onEsc = onEsc;
    this.ownsKeys = onEnter !== undefined;
    this.isForGuests = onEnter === undefined;
    this.isAsking = onEsc !== undefined;
    this.#frame = new Frame(context, theme, { keys: 'esc closes', ...text });
    this.root = this.#frame.root;
    this.#box = new ScrollBoxRenderable(context, {
      flexGrow: 1,
      focusable: false,
      paddingLeft: PANEL_PADDING,
      paddingRight: PANEL_PADDING,
      verticalScrollbarOptions: { visible: false },
    });
    this.#frame.body.add(this.#box);
    this.repaint(theme);
  }

  public press(key: KeyEvent): boolean {
    if (this.#onEnter === undefined) {
      return false;
    }
    if (this.#isYes(key)) {
      this.#onEnter();
      return true;
    }
    const { name } = key;
    if (name === 'escape' && this.#onEsc !== undefined) {
      this.#onEsc();
      return true;
    }
    const steps = readScrollKey(name);
    this.#box.scrollBy(steps);
    return steps !== 0;
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    for (const child of this.#box.getChildren()) {
      child.destroyRecursively();
    }
    for (const child of this.#createContent(this.#context, theme)) {
      this.#box.add(child);
    }
  }

  public close(): void {
    this.root.destroyRecursively();
  }
}

/** How many lines a key goes down. Zero for another key. */
export function readScrollKey(name: string): number {
  return STEPS.get(name) ?? 0;
}

function isEnter({ name }: KeyEvent): boolean {
  return name === 'return';
}

export function createHelp(context: RenderContext, theme: Theme): readonly Renderable[] {
  return KEYS.map(([key, what]) => createLine(context, theme, [key.padEnd(KEY_WIDTH), what]));
}

/** Each command and file of the session. */
export function createLog(items: readonly Item[]): Content {
  return (context, theme) => {
    const lines = items
      .filter((item) => item.kind === 'action')
      .flatMap(({ calls, state, tool }) =>
        calls.map(({ target }) => {
          const name = state === 'failed' ? `${tool} x` : tool;
          return createLine(context, theme, [name.padEnd(LINE_WIDTH), toLine(target)]);
        }),
      );
    return lines.length > 0 ? lines : [createLine(context, theme, ['', 'Nothing yet'])];
  };
}

/** What Udon changed, one file after the other. */
export function createChanges(items: readonly Item[]): Content {
  return (context, theme) => {
    const files = new Map<string, string[]>();
    for (const { calls, state, tool } of items.filter((item) => item.kind === 'action')) {
      if ((tool === 'edit' || tool === 'write') && state !== 'failed') {
        for (const { output, target } of calls) {
          files.set(target, [...(files.get(target) ?? []), readDiff(output).trimEnd()]);
        }
      }
    }
    if (files.size === 0) {
      return [createLine(context, theme, ['', 'Nothing yet'])];
    }
    return [...files].flatMap(([file, diffs]) => {
      const { added, removed } = countChanges(diffs.join('\n'));
      const lines = diffs.flatMap((diff) => diff.split('\n'));
      return [
        createLine(context, theme, [file, `  +${added} -${removed}`]),
        createDetail(lines, { context, theme }),
      ];
    });
  };
}

export function createLine(
  context: RenderContext,
  theme: Theme,
  [name, value]: readonly [name: string, value: string],
): Renderable {
  return new TextRenderable(context, {
    content: toStyledText([
      { color: inkOf(theme), text: name },
      { color: inkOf(theme, STRENGTH.quiet), text: value },
    ]),
    flexShrink: 0,
    width: '100%',
  });
}
