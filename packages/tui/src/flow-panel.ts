import { ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';
import { clean, findPaused } from '@udon/events';
import type { Flow } from '@udon/events';

import type { CommandHost } from './command-host.ts';
import { describeJob, describeStand, drawRoad } from './flow-words.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { Panel } from './panel.ts';
import type { Talk } from './talk.ts';
import { readScrollKey } from './text-panel.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const KEYS = {
  none: 'esc closes',
  paused: 'g goes on   x ends the flow   ↑↓ scroll   esc closes',
  rest: '↑↓ scroll   esc closes',
} as const;
const TITLE = 'Flow';
const HELP = `Write /flow and what you want, for example:

/flow add a dark mode

The jobs in .udon/config.yaml do it one after the other. Each job has an agent of its own. It knows your request and the reports of the jobs that it needs, but not this chat.`;

interface FlowPanelEvents {
  readonly read: () => Flow | undefined;
  readonly onEnd: () => void;
  readonly onGoOn: () => void;
}

/** The road of the work, and what each agent said at its end. */
class FlowPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #context: RenderContext;
  readonly #events: FlowPanelEvents;
  readonly #frame: Frame;
  readonly #box: ScrollBoxRenderable;
  #theme: Theme;
  #shown: Flow | undefined;

  public constructor(context: RenderContext, theme: Theme, events: FlowPanelEvents) {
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

  get #isPaused(): boolean {
    return this.#shown !== undefined && findPaused(this.#shown) !== undefined;
  }

  public press({ name }: KeyEvent): boolean {
    if (name === 'escape') {
      return false;
    }
    if (name === 'g' && this.#isPaused) {
      this.#events.onGoOn();
    } else if (name === 'x' && this.#isPaused) {
      this.#events.onEnd();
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
    const some = this.#isPaused ? KEYS.paused : KEYS.rest;
    this.#frame.repaint(theme);
    this.#frame.setText({ keys: this.#shown === undefined ? KEYS.none : some, title: TITLE });
    for (const child of this.#box.getChildren()) {
      child.destroyRecursively();
    }
    if (this.#shown === undefined) {
      this.#add([{ color: inkOf(theme, STRENGTH.quiet), text: HELP }]);
    } else {
      this.#show(this.#shown);
    }
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  #show(flow: Flow): void {
    const quiet = inkOf(this.#theme, STRENGTH.quiet);
    this.#add([{ color: inkOf(this.#theme), isBold: true, text: clean(flow.request) }]);
    this.#add(drawRoad(flow, this.#theme));
    if (this.#isPaused || flow.isEnded) {
      this.#add([{ color: quiet, text: describeStand(flow) }]);
    }
    for (const job of flow.jobs.filter(({ report }) => report !== '')) {
      const { role, sign } = describeJob(job);
      this.#add([
        {
          color: inkOf(this.#theme, STRENGTH.full, role),
          isBold: true,
          text: `${sign} ${job.name}\n`,
        },
        { color: inkOf(this.#theme), text: clean(job.report) },
      ]);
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

/** The key for a yes, without the panel. Gives false when no flow waits. */
export function pressGoOn(talk: Talk): boolean {
  const { facts, items } = talk.transcript;
  const last = items.at(-1);
  // The chat offers this key a moment before the turn has closed.
  const isBusy = talk.isWorking && !(last?.kind === 'flow' && last.isCurrent);
  if (isBusy || facts.flow === undefined || findPaused(facts.flow) === undefined) {
    return false;
  }
  void talk.turns.goOnWithFlow();
  return true;
}

export function openFlow(host: CommandHost): void {
  const { talk } = host;
  host.open(
    new FlowPanel(host.context, host.theme, {
      onEnd: () => {
        host.close();
        void talk.ask(async (conversation) => conversation.runFlow({ kind: 'end' }));
      },
      onGoOn: () => {
        host.close();
        pressGoOn(talk);
      },
      read: () => talk.transcript.facts.flow,
    }),
  );
}
