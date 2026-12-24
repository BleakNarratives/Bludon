import { BoxRenderable } from '@opentui/core';
import type { KeyEvent, Renderable } from '@opentui/core';

import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { Finder } from './finder.ts';
import { Frame, PANEL_PADDING } from './panel.ts';
import type { FrameText, Panel } from './panel.ts';
import { SessionPreview } from './session-preview.ts';
import { toLine } from './text.ts';
import type { Theme } from './theme.ts';
import { describeAge } from './when.ts';

/** Below this, only the list fits. */
const MIN_WIDTH = 100;
const LIST_WIDTH = '46%';

/** The list on the left, and the end of the chosen conversation on the right. */
class SessionsPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  public readonly isWide = true;
  readonly #host: CommandHost;
  #text: FrameText;
  readonly #frame: Frame;
  readonly #finder: Finder;
  readonly #preview: SessionPreview;
  #sessions: readonly EarlierSession[] = [];

  public constructor(host: CommandHost) {
    const { context, theme } = host;
    this.#host = host;
    this.#text = {
      keys: `enter opens   ↑ ↓ chooses   esc ${host.talk.isNew ? 'starts a new one' : 'closes'}`,
      title: 'Sessions',
    };
    this.#frame = new Frame(context, theme, this.#text);
    this.#finder = new Finder(context, theme, {
      onChoose: ({ id }) => {
        this.#open(id);
      },
      onEmpty: () => {
        this.#preview.empty();
      },
      onMove: ({ id }) => {
        this.#frame.setText(this.#text);
        this.#look(id);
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

  public show(sessions: readonly EarlierSession[]): void {
    this.#sessions = sessions;
    this.#text = { ...this.#text, title: `Sessions of this folder  ${sessions.length}` };
    this.#frame.setText(this.#text);
    const now = new Date();
    const own = this.#host.talk.sessionId;
    this.#finder.show(
      sessions.map(({ id, state, text, title, usedAt }) => {
        const { group, time } = describeAge(usedAt, now);
        return {
          group,
          hidden: `${id} ${text}`,
          hint:
            id === own
              ? 'this one'
              : { closed: time, elsewhere: 'open elsewhere', works: 'works now' }[state],
          id,
          text: toLine(title) || 'no text',
        };
      }),
    );
    const [first] = sessions;
    if (first !== undefined) {
      this.#look(first.id);
    }
  }

  public focus(): void {
    this.#finder.focus();
  }

  public press(key: KeyEvent): boolean {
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

  #open(id: string): void {
    const isOwn = id === this.#host.talk.sessionId;
    if (
      !isOwn &&
      this.#sessions.some((session) => session.id === id && session.state === 'elsewhere')
    ) {
      this.#frame.setText({ ...this.#text, title: 'Another Udon has this session open' });
      return;
    }
    this.#host.close();
    if (!isOwn) {
      void this.#host.startSession(id);
    }
  }

  #look(id: string): void {
    const session = this.#sessions.find((one) => one.id === id);
    if (session !== undefined && this.#preview.root.visible) {
      void this.#preview.show(session);
    }
  }
}

/** Opens the earlier sessions of the project, with what was said in the chosen one. */
export async function openSessions(host: CommandHost): Promise<void> {
  const panel = new SessionsPanel(host);
  host.open(panel);
  const sessions = await host.backend.listSessions();
  if (host.isOpen(panel)) {
    panel.show(sessions);
  }
}
