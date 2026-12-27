import type { KeyEvent, Renderable } from '@opentui/core';

import type { CommandHost } from './command-host.ts';
import { Finder } from './finder.ts';
import { Frame } from './panel.ts';
import type { FrameText, Panel } from './panel.ts';
import { createSections } from './sections.ts';
import { TextPanel } from './text-panel.ts';
import { cut, showHidden, toLine } from './text.ts';
import type { Theme } from './theme.ts';

const FACT_LENGTH = 40;
const GROUPS = { personal: 'You, in every project', project: 'This project' } as const;
const KEYS = 'enter reads   ctrl+x deletes   esc closes';

/** One thing that later sessions know. */
export interface Memory {
  readonly name: string;
  readonly scope: 'personal' | 'project';
  /** One sentence that each session gets. */
  readonly fact: string;
  /** What an agent looks up when it needs it. Empty when the fact says all. */
  readonly details: string;
  /** The whole file, so that nobody deletes a newer one. */
  readonly text: string;
}

export interface MemoryBackend {
  /** Those of this project, and then those about the developer. */
  readonly listMemories: () => Promise<readonly Memory[]>;
  /** Gives false when it changed in the meantime, and then it stays. */
  readonly forgetMemory: (memory: Memory) => Promise<boolean>;
}

/** All that Udon remembers here. The developer reads one, or deletes it. */
class MemoriesPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  readonly #host: CommandHost;
  readonly #frame: Frame;
  readonly #finder: Finder;
  #text: FrameText = { keys: KEYS, title: 'Memories' };
  #memories: readonly Memory[] = [];
  /** The next ctrl+x deletes this one. */
  #asked: Memory | undefined;

  public constructor(host: CommandHost) {
    const { context, theme } = host;
    this.#host = host;
    this.#frame = new Frame(context, theme, this.#text);
    this.#finder = new Finder(context, theme, {
      empty: 'Nothing yet. Tell the agent what it should remember.',
      onChoose: () => {
        this.#read();
      },
      onMove: () => {
        this.#forgetQuestion();
      },
    });
    this.#frame.body.add(this.#finder.root);
    this.root = this.#frame.root;
  }

  get #chosen(): Memory | undefined {
    const id = this.#finder.chosen?.id;
    return this.#memories.find((memory) => nameRow(memory) === id);
  }

  /** `news` stands in the title until the next key. */
  public async refresh(news = ''): Promise<void> {
    const memories = await this.#host.backend.listMemories();
    // The developer can have closed the list by now.
    if (!this.#host.isOpen(this)) {
      return;
    }
    this.#memories = memories;
    this.#text = { keys: KEYS, title: `Memories  ${memories.length}` };
    this.#tell(news);
    this.#finder.show(
      memories.map((memory) => ({
        group: GROUPS[memory.scope],
        hidden: `${memory.name} ${memory.details}`,
        hint: memory.details === '' ? '' : 'more',
        id: nameRow(memory),
        text: toLine(showHidden(memory.fact)),
      })),
      this.#finder.chosen?.id,
    );
  }

  public focus(): void {
    this.#finder.focus();
  }

  public press(key: KeyEvent): boolean {
    if (key.ctrl && key.name === 'x') {
      void this.#delete();
      return true;
    }
    this.#forgetQuestion();
    return this.#finder.press(key);
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    this.#finder.repaint(theme);
  }

  public close(): void {
    this.root.destroyRecursively();
  }

  /** Shows all of it, because the list has only one line for each. */
  #read(): void {
    const memory = this.#chosen;
    if (memory === undefined) {
      return;
    }
    const { details, fact, name, scope } = memory;
    const host = this.#host;
    host.open(
      new TextPanel(host.context, host.theme, {
        content: (context, theme) =>
          createSections(context, theme, [
            { lines: [toLine(showHidden(fact))], title: GROUPS[scope] },
            ...(details === ''
              ? []
              : [{ lines: showHidden(details).split('\n'), title: 'Details' }]),
          ]),
        keys: 'enter goes back   ↑ ↓ scroll   esc closes',
        onEnter: () => {
          void openMemories(host);
        },
        title: name,
      }),
    );
  }

  async #delete(): Promise<void> {
    const memory = this.#chosen;
    if (memory === undefined) {
      return;
    }
    const fact = cut(toLine(showHidden(memory.fact)), FACT_LENGTH);
    if (this.#asked !== memory) {
      this.#asked = memory;
      this.#tell(`Delete "${fact}"? ctrl+x again deletes it for good`);
      return;
    }
    this.#asked = undefined;
    let news = 'It changed in the meantime, so it is still there.';
    try {
      if (await this.#host.backend.forgetMemory(memory)) {
        news = 'Deleted. A session that is open can still know it.';
      }
    } catch (error) {
      news = `Not deleted: ${error instanceof Error ? error.message : String(error)}`;
    }
    await this.refresh(news);
  }

  /** Another key is a no. */
  #forgetQuestion(): void {
    this.#asked = undefined;
    this.#tell('');
  }

  #tell(news: string): void {
    this.#frame.setText(news === '' ? this.#text : { ...this.#text, title: news });
  }
}

export async function openMemories(host: CommandHost): Promise<void> {
  const panel = new MemoriesPanel(host);
  host.open(panel);
  await panel.refresh();
}

function nameRow({ name, scope }: Memory): string {
  return `${scope}:${name}`;
}
