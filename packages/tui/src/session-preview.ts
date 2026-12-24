import { BoxRenderable, ScrollBoxRenderable, TextRenderable } from '@opentui/core';
import type { RenderContext, SyntaxStyle } from '@opentui/core';

import { describeLive } from './actions.ts';
import type { Backend, EarlierSession } from './backend.ts';
import { createItemView, createSyntax } from './item-view.ts';
import { namePlace } from './labels.ts';
import { cut, toLine, toStyledText } from './text.ts';
import { inkOf, STRENGTH, tintOf } from './theme.ts';
import type { Theme } from './theme.ts';
import { Transcript } from './transcript.ts';
import type { Item } from './transcript.ts';

/** The end says best where a session stopped. */
const LAST_ITEMS = 24;
const TITLE_LENGTH = 200;
const PADDING = 2;
const GROUND = 0.04;

interface Read {
  readonly items: readonly Item[];
  /** The step that runs now. */
  readonly live: string;
}

/** The end of a conversation, as it looks in the chat. */
export class SessionPreview {
  public readonly root: BoxRenderable;
  readonly #context: RenderContext;
  readonly #readHistory: Backend['readHistory'];
  readonly #known = new Map<string, Read>();
  readonly #head: TextRenderable;
  readonly #body: ScrollBoxRenderable;
  #theme: Theme;
  #syntax: SyntaxStyle;
  #session: EarlierSession | undefined;

  public constructor(context: RenderContext, theme: Theme, readHistory: Backend['readHistory']) {
    this.#context = context;
    this.#theme = theme;
    this.#readHistory = readHistory;
    this.#syntax = createSyntax(context, theme);
    this.root = new BoxRenderable(context, {
      flexGrow: 1,
      flexShrink: 1,
      height: '100%',
      padding: 1,
      paddingLeft: PADDING,
      paddingRight: PADDING,
    });
    this.#head = new TextRenderable(context, { flexShrink: 0, width: '100%' });
    this.#body = new ScrollBoxRenderable(context, {
      flexGrow: 1,
      flexShrink: 1,
      focusable: false,
      stickyScroll: true,
      stickyStart: 'bottom',
      verticalScrollbarOptions: { visible: false },
      width: '100%',
    });
    this.root.add(this.#head);
    this.root.add(this.#body);
    this.root.backgroundColor = tintOf(theme, GROUND);
  }

  public async show(session: EarlierSession): Promise<void> {
    const version = nameVersion(session);
    const isSame = this.#session !== undefined && nameVersion(this.#session) === version;
    this.#session = session;
    if (!isSame) {
      this.#draw();
    }
    const known = this.#known.get(version);
    // An agent that works says more and more.
    if (known !== undefined && session.state !== 'works') {
      return;
    }
    const found = await this.#read(session.id);
    this.#known.set(version, found);
    // The developer can be at another session by now.
    if (this.#session === session && !Bun.deepEquals(found, known)) {
      this.#draw();
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.root.backgroundColor = tintOf(theme, GROUND);
    const old = this.#syntax;
    this.#syntax = createSyntax(this.#context, theme);
    this.#draw();
    old.destroy();
  }

  public empty(): void {
    this.#session = undefined;
    this.#head.content = '';
    this.#clear();
  }

  public close(): void {
    this.empty();
    this.#syntax.destroy();
  }

  async #read(id: string): Promise<Read> {
    const transcript = new Transcript();
    try {
      for (const event of await this.#readHistory(id)) {
        transcript.apply(event);
      }
    } catch {
      transcript.note('Udon cannot read this conversation.', true);
    }
    return {
      items: transcript.items.slice(-LAST_ITEMS),
      live: describeLive(transcript.live),
    };
  }

  #clear(): void {
    for (const child of this.#body.getChildren()) {
      child.destroyRecursively();
    }
  }

  #draw(): void {
    const session = this.#session;
    if (session === undefined) {
      return;
    }
    const theme = this.#theme;
    this.#head.content = toStyledText([
      { color: inkOf(theme), isBold: true, text: cut(toLine(session.title), TITLE_LENGTH) },
      { color: inkOf(theme, STRENGTH.quiet), text: `\n${describe(session)}` },
      { color: inkOf(theme, STRENGTH.faint), text: `\n${session.id}` },
    ]);
    this.#clear();
    const { items = [], live = '' } = this.#known.get(nameVersion(session)) ?? {};
    for (const [index, item] of items.entries()) {
      const isJoined =
        (item.kind === 'action' || item.kind === 'note') && items[index - 1]?.kind === item.kind;
      const view = createItemView(item, {
        context: this.#context,
        isFirst: !isJoined,
        isOpen: false,
        onToggle: () => {
          // It only shows. The details are in the session.
        },
        syntax: this.#syntax,
        theme,
      });
      // The last line shows a call until it has ended.
      view.visible = item.kind !== 'action' || item.calls.length > 0;
      view.marginTop = isJoined ? 0 : 1;
      this.#body.add(view);
    }
    if (session.state === 'works' && live !== '') {
      const line = { content: live, fg: inkOf(theme, STRENGTH.full, 'works'), marginTop: 1 };
      this.#body.add(new TextRenderable(this.#context, line));
    }
  }
}

function describe(session: EarlierSession): string {
  return [session.folder, namePlace(session), session.model]
    .filter((part) => part !== undefined)
    .join('   ');
}

/** The end of a conversation is another one after its state changed. */
function nameVersion({ id, state }: EarlierSession): string {
  return `${id} ${state}`;
}
