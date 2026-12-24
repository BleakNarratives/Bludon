import { BoxRenderable } from '@opentui/core';
import type { KeyEvent, Renderable } from '@opentui/core';

import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { Deletion } from './deletion.ts';
import { Finder } from './finder.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { FrameText, Panel } from './panel.ts';
import { SessionPreview } from './session-preview.ts';
import { toLine } from './text.ts';
import type { Theme } from './theme.ts';

/** Below this, only the list fits. */
const MIN_WIDTH = 100;
const LIST_WIDTH = '46%';

/** What one list of sessions shows. */
export interface SessionsView {
  readonly title: string;
  /** What stands there when it has none. */
  readonly empty: string;
  readonly read: () => Promise<readonly EarlierSession[]>;
  /** In the order of the list. */
  readonly createRows: (sessions: readonly EarlierSession[]) => readonly {
    readonly group: string;
    readonly hint: string;
    readonly session: EarlierSession;
  }[];
  readonly onOpen: (session: EarlierSession, tell: (problem: string) => void) => void;
}

/** The list on the left, and the end of the chosen conversation on the right. */
export class SessionsPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #host: CommandHost;
  readonly #view: SessionsView;
  readonly #deletion: Deletion;
  #text: FrameText;
  readonly #frame: Frame;
  readonly #finder: Finder;
  readonly #preview: SessionPreview;
  #sessions: readonly EarlierSession[] = [];

  public constructor(host: CommandHost, view: SessionsView) {
    const { context, theme } = host;
    this.#host = host;
    this.#view = view;
    this.#text = {
      keys: `enter opens   ctrl+x deletes   ↑ ↓ chooses   esc ${host.talk.isNew ? 'starts a new one' : 'closes'}`,
      title: view.title,
    };
    this.#frame = new Frame(context, theme, this.#text);
    this.#deletion = new Deletion(host, {
      onDeleted: async () => this.refresh(),
      tell: (text) => {
        if (host.isOpen(this)) {
          this.#frame.setText({ ...this.#text, ...(text !== '' && { title: text }) });
        }
      },
    });
    this.#finder = new Finder(context, theme, {
      empty: view.empty,
      onChoose: ({ id }) => {
        this.#open(id);
      },
      onEmpty: () => {
        this.#preview.empty();
      },
      onMove: () => {
        this.#frame.setText(this.#text);
        this.#look();
      },
    });
    this.#preview = new SessionPreview(context, theme, host.backend.readHistory);
    const columns = new BoxRenderable(context, {
      columnGap: PANEL_PADDING,
      flexDirection: 'row',
      flexGrow: 1,
      flexShrink: 1,
      paddingBottom: 1,
      paddingRight: PANEL_PADDING,
      width: '100%',
    });
    const hasPreview = context.width >= MIN_WIDTH;
    const left = new BoxRenderable(context, {
      flexShrink: 0,
      height: '100%',
      width: hasPreview ? LIST_WIDTH : '100%',
    });
    left.add(this.#finder.root);
    columns.add(left);
    columns.add(this.#preview.root);
    this.#preview.root.visible = hasPreview;
    this.#frame.body.add(columns);
    this.root = this.#frame.root;
  }

  get #chosen(): EarlierSession | undefined {
    const id = this.#finder.chosen?.id;
    return this.#sessions.find((one) => one.id === id);
  }

  public async refresh(): Promise<void> {
    const sessions = await this.#view.read();
    // The developer can have closed the list by now.
    if (this.#host.isOpen(this)) {
      this.#show(sessions);
    }
  }

  public focus(): void {
    this.#finder.focus();
  }

  public press(key: KeyEvent): boolean {
    if (key.ctrl && key.name === 'x') {
      this.#deletion.press(this.#chosen);
      return true;
    }
    this.#deletion.forget();
    return this.#finder.press(key);
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    this.#finder.repaint(theme);
    this.#preview.repaint(theme);
  }

  public close(): void {
    this.#preview.close();
    this.root.destroyRecursively();
  }

  #show(sessions: readonly EarlierSession[]): void {
    this.#sessions = sessions;
    this.#text = { ...this.#text, title: `${this.#view.title}  ${sessions.length}` };
    this.#frame.setText(this.#text);
    this.#finder.show(
      this.#view.createRows(sessions).map(({ group, hint, session: { id, text, title } }) => ({
        group,
        hidden: `${id} ${text}`,
        hint,
        id,
        text: toLine(title) || 'no text',
      })),
      this.#finder.chosen?.id,
    );
    this.#look();
  }

  #open(id: string): void {
    const session = this.#sessions.find((one) => one.id === id);
    if (session !== undefined) {
      this.#view.onOpen(session, (title) => {
        this.#frame.setText({ ...this.#text, title });
      });
    }
  }

  #look(): void {
    const session = this.#chosen;
    if (session === undefined) {
      this.#preview.empty();
    } else if (this.#preview.root.visible) {
      void this.#preview.show(session);
    }
  }
}
