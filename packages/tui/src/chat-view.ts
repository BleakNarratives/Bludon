import { BoxRenderable, MarkdownRenderable, ScrollBoxRenderable } from '@opentui/core';
import type { Renderable, RenderContext, SyntaxStyle } from '@opentui/core';

import { describeOpening, isOwnCommand } from './actions.ts';
import type { Opening } from './connection.ts';
import { drawSmallFace, FACE_HEIGHT } from './face.ts';
import type { Feeling } from './face.ts';
import { createItemView, createSyntax, placeItem } from './item-view.ts';
import { LiveLine } from './live-line.ts';
import { Logo } from './logo.ts';
import type { Point } from './text.ts';
import type { Theme } from './theme.ts';
import type { Item, Transcript } from './transcript.ts';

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
  readonly #logo: Logo;
  readonly #list: BoxRenderable;
  readonly #live: LiveLine;
  /** The messages that the agent has not read. They stand after the step that runs now. */
  readonly #waiting: BoxRenderable;
  readonly #shown: Shown[] = [];
  readonly #toggled = new Set<number>();
  #transcript: Transcript;
  #theme: Theme;
  #syntax: SyntaxStyle;
  #areAllOpen = false;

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
    this.#logo = new Logo(context, theme);
    this.#list = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
    this.#waiting = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
    this.#live = new LiveLine(context);
    this.root.add(this.#logo.root);
    this.root.add(this.#list);
    this.root.add(this.#live.root);
    this.root.add(this.#waiting);
  }

  public isOnBowl({ column, row }: Point): boolean {
    const { height, screenX, screenY, width } = this.#logo.face;
    const isInside = column >= screenX && column < screenX + width;
    return isInside && row > screenY && row < screenY + height;
  }

  /** A small face for when the chat has scrolled the bowl away. Empty while the bowl is there. */
  public drawSmallFace(feeling: Feeling, now: number): string {
    const isBowlVisible = this.#logo.face.screenY + FACE_HEIGHT > this.root.screenY + 1;
    return isBowlVisible ? '' : drawSmallFace(feeling, now);
  }

  public setTitle({ folder, model, version }: Title): void {
    this.#logo.setText(version, [model, folder]);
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
    this.#logo.repaint(theme);
    const old = this.#syntax;
    this.#syntax = createSyntax(this.#context, theme);
    this.#rebuild();
    this.#live.repaint();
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
      // The developer ran their own command to see what it says.
      const isUsual = this.#areAllOpen || isOwnCommand(item);
      const isOpen = isUsual !== this.#toggled.has(index);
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
    this.#logo.face.tick(feeling, now, target);
  }

  /** The line at the end of the chat that says what Udon does now. */
  public tickLive(isWorking: boolean, opening: Opening | undefined, now: number): void {
    const { step: recipe } = this.#transcript;
    const setup = isWorking || recipe === undefined ? undefined : `sets up the sandbox: ${recipe}`;
    const step = (opening && describeOpening(opening)) ?? setup;
    if (!isWorking && step === undefined) {
      this.#live.hide();
      return;
    }
    this.#live.tick(
      {
        call: this.#transcript.live,
        esc: this.#transcript.hasWaiting ? 'esc reads your message now' : 'esc stops',
        now,
        step,
      },
      { context: this.#context, syntax: this.#syntax, theme: this.#theme },
    );
  }

  #show(index: number, item: Item, isOpen: boolean): void {
    const old = this.#shown[index];
    const { view } = old ?? {};
    // The name of Udon can stand above the words.
    const words = view instanceof MarkdownRenderable ? view : view?.getChildren().at(-1);
    if (
      item.kind === 'answer' &&
      old?.item.kind === 'answer' &&
      words instanceof MarkdownRenderable
    ) {
      words.content = item.text;
      words.streaming = !item.isComplete;
      this.#shown[index] = { ...old, isOpen, item };
      return;
    }
    const place = placeItem(this.#transcript.items, index);
    const next = createItemView(item, {
      ...place,
      context: this.#context,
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
    next.marginTop = place.isFirst ? 1 : 0;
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
