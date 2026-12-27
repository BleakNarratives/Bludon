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
const REASON_LENGTH = 60;
const AUTHOR_LENGTH = 24;
const GROUPS = {
  company: 'The company',
  personal: 'You, in every project',
  project: 'This project',
} as const;
const DAY_CHARS = 10;
const KEYS = 'enter reads   ctrl+x deletes   esc closes';

/** One thing that later sessions know. */
export interface Memory {
  readonly name: string;
  readonly scope: 'company' | 'personal' | 'project';
  /** Who wrote it, as they say. Only for the company. */
  readonly author?: string | undefined;
  /** In milliseconds. */
  readonly writtenAt?: number | undefined;
  /**
   * `waits` is a change that the others do not have yet. `late` did not go out, because somebody
   * changed the same memory first.
   */
  readonly state?: 'late' | 'shared' | 'waits' | undefined;
  /** One sentence that each session gets. */
  readonly fact: string;
  /** What an agent looks up when it needs it. Empty when the fact says all. */
  readonly details: string;
  /** The whole file, so that nobody deletes a newer one. */
  readonly text: string;
}

export interface MemoryBackend {
  /** Those of this project, those about the developer, and then those of the company. */
  readonly listMemories: () => Promise<readonly Memory[]>;
  /** Gives false when it changed in the meantime, and then it stays. */
  readonly forgetMemory: (memory: Memory) => Promise<boolean>;
  /**
   * Gets the news of the company. Gives the reason when that did not work, and nothing when there is
   * no memory of a company.
   */
  readonly syncMemories: () => Promise<string | undefined>;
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
        hidden: `${memory.name} ${memory.details} ${memory.author ?? ''}`,
        hint: describeState(memory),
        id: nameRow(memory),
        text: toLine(showHidden(nameFact(memory))),
      })),
      this.#finder.chosen?.id,
    );
  }

  /** The list is there at once, and the news of the company come when they are there. */
  public async sync(): Promise<void> {
    const problem = await this.#host.backend.syncMemories();
    if (problem !== undefined && this.#host.isOpen(this)) {
      const reason = cut(toLine(showHidden(problem)), REASON_LENGTH);
      await this.refresh(
        problem === '' ? '' : `The memory of the company does not answer: ${reason}`,
      );
    }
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
    const { author, details, name, scope, writtenAt = 0 } = memory;
    const host = this.#host;
    host.open(
      new TextPanel(host.context, host.theme, {
        content: (context, theme) =>
          createSections(context, theme, [
            { lines: [toLine(showHidden(nameFact(memory)))], title: GROUPS[scope] },
            ...(details === ''
              ? []
              : [{ lines: showHidden(details).split('\n'), title: 'Details' }]),
            ...(author === undefined
              ? []
              : [
                  {
                    lines: [
                      `${toLine(showHidden(author))}, ${new Date(writtenAt).toISOString().slice(0, DAY_CHARS)}`,
                      ...describeWay(memory),
                    ],
                    title: 'Written by',
                  },
                ]),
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
    const fact = cut(toLine(showHidden(nameFact(memory))), FACT_LENGTH);
    if (this.#asked !== memory) {
      this.#asked = memory;
      this.#tell(askDelete(memory, fact));
      return;
    }
    this.#asked = undefined;
    let news = 'It changed in the meantime, so it is still there.';
    try {
      if (await this.#host.backend.forgetMemory(memory)) {
        news = isOwnChange(memory)
          ? 'Taken back. It never left this computer.'
          : 'Deleted. A session that is open can still know it.';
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
  await panel.sync();
}

/** The team can have one text and this person another one, so the state is a part of the name. */
function nameRow(memory: Memory): string {
  return `${memory.scope}:${isOwnChange(memory) ? 'own' : ''}:${memory.name}`;
}

/** The others do not have it. */
function isOwnChange({ state }: Memory): boolean {
  return state === 'late' || state === 'waits';
}

/** A change without a text takes the memory away. */
function nameFact({ fact, name, state }: Memory): string {
  return fact === '' && state !== undefined ? `Forget ${name}` : fact;
}

function describeState({ author, details, state }: Memory): string {
  switch (state) {
    case 'late': {
      return 'not sent: it changed';
    }
    case 'waits': {
      return 'not sent yet';
    }
    case 'shared':
    case undefined: {
      const name = toLine(showHidden((author ?? '').replace(/ <[^>]*>$/u, '')));
      return [details === '' ? '' : 'more', cut(name, AUTHOR_LENGTH)].filter(Boolean).join('  ');
    }
  }
}

function describeWay({ state }: Memory): readonly string[] {
  if (state === 'late') {
    return [
      'Your change did not go out, because somebody changed the same memory first.',
      'Take it back with ctrl+x in the list, and tell the agent again when it is still right.',
    ];
  }
  return state === 'waits'
    ? ['It waits on this computer, because the store does not answer. Udon sends it later.']
    : [];
}

function askDelete(memory: Memory, fact: string): string {
  if (isOwnChange(memory)) {
    return `Take back "${fact}"? ctrl+x again does it`;
  }
  return memory.scope === 'company'
    ? `For everybody, delete "${fact}"? ctrl+x again does it`
    : `Delete "${fact}"? ctrl+x again deletes it for good`;
}
