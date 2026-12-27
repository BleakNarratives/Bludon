import { ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';
import type { Check } from '@udon/events';

import { createDetail } from './action-view.ts';
import { describeCheck, describeResult } from './check-words.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { Panel } from './panel.ts';
import { readScrollKey } from './text-panel.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const KEYS = {
  failed: 'enter tells the agent   r runs it again   ↑↓ scroll   esc closes',
  none: 'r runs it   esc closes',
  passed: 'r runs it again   ↑↓ scroll   esc closes',
  runs: 's stops it   esc closes',
  stopped: 'r runs it again   ↑↓ scroll   esc closes',
} as const;
const TITLE = 'Check in a clean sandbox';

export interface CheckPanelEvents {
  readonly read: () => Check | undefined;
  readonly onRun: () => void;
  readonly onStop: () => void;
  /** The developer wants the agent to repair it. */
  readonly onTell: () => void;
}

/** The evidence: what ran, where, on which files, and what it printed. */
export class CheckPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #context: RenderContext;
  readonly #events: CheckPanelEvents;
  readonly #frame: Frame;
  readonly #box: ScrollBoxRenderable;
  #theme: Theme;
  #shown: Check | undefined;

  public constructor(context: RenderContext, theme: Theme, events: CheckPanelEvents) {
    this.#context = context;
    this.#theme = theme;
    this.#events = events;
    this.#frame = new Frame(context, theme, { keys: KEYS.none, title: TITLE });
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

  public press({ name }: KeyEvent): boolean {
    if (name === 'escape') {
      return false;
    }
    const state = this.#events.read()?.state;
    if (name === 'r' && state !== 'runs') {
      this.#events.onRun();
    } else if (name === 's' && state === 'runs') {
      this.#events.onStop();
    } else if (name === 'return' && state === 'failed') {
      this.#events.onTell();
    } else {
      this.#box.scrollBy(readScrollKey(name));
    }
    return true;
  }

  public tick(): void {
    if (this.#events.read() !== this.#shown) {
      this.repaint(this.#theme);
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#shown = this.#events.read();
    this.#frame.repaint(theme);
    this.#frame.setText({ keys: KEYS[this.#shown?.state ?? 'none'], title: TITLE });
    for (const child of this.#box.getChildren()) {
      child.destroyRecursively();
    }
    if (this.#shown === undefined) {
      this.#add([
        { color: inkOf(theme, STRENGTH.quiet), text: 'No check ran in this session yet.' },
      ]);
    } else {
      this.#show(this.#shown);
    }
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  #show(check: Check): void {
    const { command, endedAt, files, output, place } = check;
    const { role, sign, word } = describeCheck(check);
    const quiet = inkOf(this.#theme, STRENGTH.quiet);
    this.#add([
      { color: inkOf(this.#theme, STRENGTH.full, role), isBold: true, text: `${sign} ${word}` },
      { color: quiet, text: `  ${describeResult(check)}` },
    ]);
    this.#add([{ color: inkOf(this.#theme), text: `$ ${command}` }]);
    const at = endedAt === null ? '' : ` · ${new Date(endedAt).toLocaleString()}`;
    this.#add([
      {
        color: quiet,
        text: `${files} files, copied to a new sandbox in ${place}${at}\nOnly the recipe ran there. Nothing that the agent installed is in it.`,
      },
    ]);
    if (output !== '') {
      this.#box.add(
        createDetail(output.split('\n'), { context: this.#context, theme: this.#theme }),
      );
    }
  }

  #add(spans: readonly Span[]): void {
    this.#box.add(
      new TextRenderable(this.#context, {
        content: toStyledText(spans),
        flexShrink: 0,
        marginBottom: 1,
        width: '100%',
      }),
    );
  }
}
