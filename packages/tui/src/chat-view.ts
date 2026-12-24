import {
  BoxRenderable,
  MarkdownRenderable,
  ScrollBoxRenderable,
  TextRenderable,
} from '@opentui/core';
import type { Renderable, RenderContext, SyntaxStyle } from '@opentui/core';

import { describeLive, describeOpening } from './actions.ts';
import type { Opening } from './connection.ts';
import { drawSmallFace, Face, FACE_HEIGHT } from './face.ts';
import type { Feeling } from './face.ts';
import { createItemView, createSyntax } from './item-view.ts';
import type { Point } from './text.ts';
import { toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';
import type { Item, Transcript } from './transcript.ts';

const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const TICKS_IN_SECOND = 8;
/** Before that, the seconds say nothing. */
const SLOW_SECONDS = 3;
const LOGO_GAP = 3;
const TITLE_TOP = 3;

export interface Title {
  readonly version: string;
  readonly model: string;
  readonly folder: string;
}

interface Shown {
  readonly item: Item;
  readonly isOpen: boolean;
  readonly view: Renderable;
}

/** The logo, then the messages, the answers, and one line for each thing that Udon did. */
export class ChatView {
  public readonly root: ScrollBoxRenderable;
  readonly #context: RenderContext;
  readonly #face: Face;
  readonly #title: TextRenderable;
  readonly #list: BoxRenderable;
  readonly #live: TextRenderable;
  /** The messages that the agent has not read. They stand after the step that runs now. */
  readonly #waiting: BoxRenderable;
  readonly #shown: Shown[] = [];
  readonly #toggled = new Set<number>();
  #transcript: Transcript;
  #theme: Theme;
  #syntax: SyntaxStyle;
  #areAllOpen = false;
  #liveText = '';
  #liveTicks = 0;

  public constructor(context: RenderContext, theme: Theme, transcript: Transcript) {
    this.#context = context;
    this.#theme = theme;
    this.#transcript = transcript;
    this.#syntax = createSyntax(context, theme);
    this.root = new ScrollBoxRenderable(context, {
      // Air between the last line and the message box.
      contentOptions: { paddingBottom: 1 },
      flexGrow: 1,
      flexShrink: 1,
      focusable: false,
      stickyScroll: true,
      stickyStart: 'bottom',
      verticalScrollbarOptions: { visible: false },
      width: '100%',
    });
    this.#face = new Face(context, theme);
    this.#title = new TextRenderable(context, {
      flexShrink: 1,
      marginTop: TITLE_TOP,
      truncate: true,
      wrapMode: 'none',
    });
    this.#list = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
    this.#waiting = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
    this.#live = new TextRenderable(context, {
      height: 1,
      marginTop: 1,
      visible: false,
      width: '100%',
    });
    const logo = new BoxRenderable(context, {
      columnGap: LOGO_GAP,
      flexDirection: 'row',
      flexShrink: 0,
      height: FACE_HEIGHT,
      width: '100%',
    });
    logo.add(this.#face);
    logo.add(this.#title);
    this.root.add(logo);
    this.root.add(this.#list);
    this.root.add(this.#live);
    this.root.add(this.#waiting);
  }

  public isOnBowl({ column, row }: Point): boolean {
    const { height, screenX, screenY, width } = this.#face;
    const isInside = column >= screenX && column < screenX + width;
    return isInside && row > screenY && row < screenY + height;
  }

  /** A small face for when the chat has scrolled the bowl away. Empty while the bowl is there. */
  public drawSmallFace(feeling: Feeling, now: number): string {
    const isBowlVisible = this.#face.screenY + FACE_HEIGHT > this.root.screenY + 1;
    return isBowlVisible ? '' : drawSmallFace(feeling, now);
  }

  public setTitle({ folder, model, version }: Title): void {
    const quiet = inkOf(this.#theme, STRENGTH.quiet);
    this.#title.content = toStyledText([
      { color: inkOf(this.#theme), isBold: true, text: 'Udon' },
      { color: quiet, text: ` ${version}\n${model}\n${folder}` },
    ]);
  }

  /** Starts again with another session. */
  public open(transcript: Transcript): void {
    this.#transcript = transcript;
    this.#toggled.clear();
    this.#areAllOpen = false;
    this.#rebuild();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#face.repaint(theme);
    const old = this.#syntax;
    this.#syntax = createSyntax(this.#context, theme);
    this.#rebuild();
    old.destroy();
  }

  public toggleDetails(): void {
    this.#areAllOpen = !this.#areAllOpen;
    this.#toggled.clear();
    this.update();
  }

  /** Shows what is new in the transcript. */
  public update(): void {
    for (const { view } of this.#shown.splice(this.#transcript.items.length)) {
      view.destroyRecursively();
    }
    for (const [index, item] of this.#transcript.items.entries()) {
      const shown = this.#shown[index];
      const isOpen = this.#areAllOpen !== this.#toggled.has(index);
      if (shown?.item !== item || shown.isOpen !== isOpen) {
        this.#show(index, item, isOpen);
      }
    }
  }

  public scroll(lines: number): void {
    this.root.scrollBy(lines);
  }

  public scrollPage(direction: -1 | 1): void {
    this.root.scrollBy(direction, 'viewport');
  }

  public scrollToEnd(): void {
    this.root.scrollTo(this.root.scrollHeight);
  }

  public tick(feeling: Feeling, now: number, target: Point | undefined): void {
    this.#face.tick(feeling, now, target);
  }

  /** The line at the end of the chat that says what Udon does now. */
  public tickLive(isWorking: boolean, opening: Opening | undefined, now: number): void {
    const { step: recipe } = this.#transcript;
    const setup = isWorking || recipe === undefined ? undefined : `sets up the sandbox: ${recipe}`;
    const step = (opening && describeOpening(opening)) ?? setup;
    this.#live.visible = isWorking || step !== undefined;
    if (!this.#live.visible) {
      this.#liveTicks = 0;
      return;
    }
    const text = step ?? describeLive(this.#transcript.live);
    // Nothing stops a place that opens.
    const esc = this.#transcript.hasWaiting ? 'esc reads your message now' : 'esc stops';
    this.#liveTicks = text === this.#liveText ? this.#liveTicks + 1 : 0;
    this.#liveText = text;
    const seconds = Math.floor(this.#liveTicks / TICKS_IN_SECOND);
    this.#live.content = toStyledText([
      {
        color: inkOf(this.#theme, STRENGTH.full, 'works'),
        isBold: true,
        text: `${SPINNER.charAt(now % SPINNER.length)} `,
      },
      { color: inkOf(this.#theme), text },
      {
        color: inkOf(this.#theme, STRENGTH.faint),
        text: `${seconds < SLOW_SECONDS ? '' : `  ${seconds}s`}${step === undefined ? `  ${esc}` : ''}`,
      },
    ]);
  }

  #show(index: number, item: Item, isOpen: boolean): void {
    const old = this.#shown[index];
    const { view } = old ?? {};
    if (item.kind === 'answer' && view instanceof MarkdownRenderable) {
      view.content = item.text;
      view.streaming = !item.isComplete;
      this.#shown[index] = { isOpen, item, view };
      return;
    }
    const isJoined =
      (item.kind === 'action' || item.kind === 'note') &&
      this.#transcript.items[index - 1]?.kind === item.kind;
    const next = createItemView(item, {
      context: this.#context,
      isFirst: !isJoined,
      isOpen,
      onToggle: () => {
        this.#toggle(index);
      },
      syntax: this.#syntax,
      theme: this.#theme,
    });
    // The live line shows a call until it has ended.
    next.visible = item.kind !== 'action' || item.calls.length > 0;
    // The things that Udon did stand together. All others have air.
    next.marginTop = isJoined ? 0 : 1;
    if (item.kind === 'message' && item.isWaiting) {
      const first = this.#transcript.items.findIndex(
        (other) => other.kind === 'message' && other.isWaiting,
      );
      this.#waiting.add(next, index - first);
    } else {
      this.#list.add(next, index);
    }
    this.#shown[index] = { isOpen, item, view: next };
    view?.destroyRecursively();
  }

  #toggle(index: number): void {
    if (!this.#toggled.delete(index)) {
      this.#toggled.add(index);
    }
    this.update();
  }

  #rebuild(): void {
    for (const { view } of this.#shown.splice(0)) {
      view.destroyRecursively();
    }
    this.update();
  }
}
