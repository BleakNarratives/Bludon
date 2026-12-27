import { BoxRenderable } from '@opentui/core';
import type { Renderable, RenderContext } from '@opentui/core';

const PANEL_WIDTH = 54;
/** Below this, a panel covers the whole screen. */
const MIN_CHAT_WIDTH = 60;
const MARGIN = { max: 12, min: 2, part: 0.08 } as const;
/** Rows of a screen that has space for more air. */
const HIGH_SCREEN = 34;

/** The chat on the left, and one panel on the right when it is open. */
export class Layout {
  public readonly root: BoxRenderable;
  readonly #chat: BoxRenderable;
  readonly #side: BoxRenderable;
  readonly #context: RenderContext;
  #coversChat = false;

  public constructor(context: RenderContext, children: readonly Renderable[]) {
    this.#context = context;
    this.root = new BoxRenderable(context, {
      flexDirection: 'row',
      height: '100%',
      left: 0,
      position: 'absolute',
      top: 0,
      width: '100%',
    });
    this.#chat = new BoxRenderable(context, {
      flexGrow: 1,
      flexShrink: 1,
      height: '100%',
      paddingTop: 1,
    });
    this.#side = new BoxRenderable(context, {
      flexShrink: 0,
      height: '100%',
      visible: false,
      width: PANEL_WIDTH,
    });
    for (const child of children) {
      this.#chat.add(child);
    }
    this.root.add(this.#chat);
    this.root.add(this.#side);
    this.fit();
  }

  public get isHigh(): boolean {
    return this.#context.height >= HIGH_SCREEN;
  }

  public showPanel(panel: Renderable, coversChat = false): void {
    this.#coversChat = coversChat;
    this.#side.visible = true;
    this.#side.add(panel);
    this.fit();
  }

  public hidePanel(): void {
    this.#side.visible = false;
    this.fit();
  }

  public fit(): void {
    const { width } = this.#context;
    const isWide = !this.#coversChat && width - PANEL_WIDTH >= MIN_CHAT_WIDTH;
    this.#side.width = isWide ? PANEL_WIDTH : width;
    this.#chat.visible = isWide || !this.#side.visible;
    const room = this.#side.visible ? width - PANEL_WIDTH : width;
    const side = marginOf(room);
    this.#chat.paddingLeft = side;
    this.#chat.paddingRight = side;
    this.#chat.paddingBottom = this.isHigh ? 1 : 0;
  }
}

/** The empty columns on the left and on the right of the chat. */
export function marginOf(room: number): number {
  return Math.max(MARGIN.min, Math.min(MARGIN.max, Math.floor(room * MARGIN.part)));
}
