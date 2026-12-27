import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { WIDE } from './kitchen.ts';
import { List } from './list.ts';
import type { Row } from './list.ts';
import { toStyledText } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

/** One step, as the developer sees it. */
export interface Page {
  readonly title: string;
  readonly intro: string;
  /** What stands between the words and the choices. */
  readonly body: readonly Span[];
  readonly rows: readonly Row[];
  readonly chosen?: string | undefined;
  readonly keys: string;
}

/** Takes the place of the choices, for example the list of all models. */
export interface Insert {
  readonly root: Renderable;
  readonly press: (key: KeyEvent) => boolean;
  /** Missing when it names its keys itself. */
  readonly keys?: string;
  /** Only a step of its own has words above it. */
  readonly words?: Pick<Page, 'intro' | 'title'>;
}

const PADDING = 2;
const ABOUT_LINES = 2;
const WORDS = { max: 64, side: 4 } as const;
const INSERT = { belowWords: 14, max: 22, part: 0.7 } as const;

/** The words and the choices next to the bowl. On a narrow screen, they stand under it. */
export class WizardView {
  public readonly root: BoxRenderable;
  readonly #context: RenderContext;
  #theme: Theme;
  readonly #steps: TextRenderable;
  readonly #words: TextRenderable;
  readonly #list: List;
  /** Says more about the chosen row. Its height stays, so the page does not jump. */
  readonly #about: TextRenderable;
  readonly #keys: TextRenderable;
  readonly #place: BoxRenderable;
  #insert: Insert | undefined;
  #keyText = '';

  public constructor(context: RenderContext, theme: Theme, onChoose: (row: Row) => void) {
    this.#context = context;
    this.#theme = theme;
    this.root = new BoxRenderable(context, {
      height: '100%',
      position: 'absolute',
      right: 0,
      top: 0,
    });
    const line = { flexShrink: 0, marginLeft: PADDING, selectable: false } as const;
    this.#steps = new TextRenderable(context, { ...line, height: 1, marginBottom: 1 });
    this.#words = new TextRenderable(context, { ...line, marginBottom: 1, wrapMode: 'word' });
    this.#list = new List(context, theme, {
      onChoose,
      onMove: (row) => {
        this.#describe(row);
      },
    });
    this.#about = new TextRenderable(context, {
      ...line,
      height: ABOUT_LINES,
      marginTop: 1,
      wrapMode: 'word',
    });
    this.#list.flexGrow = 0;
    this.#keys = new TextRenderable(context, { ...line, height: 1, marginTop: 1 });
    this.#place = new BoxRenderable(context, { flexShrink: 0, visible: false, width: '100%' });
    for (const child of [
      this.#steps,
      this.#words,
      this.#list,
      this.#about,
      this.#place,
      this.#keys,
    ]) {
      this.root.add(child);
    }
    this.fit();
  }

  public get hasInsert(): boolean {
    return this.#insert !== undefined;
  }

  public fit(): void {
    const { height, width } = this.#context;
    const isWide = width >= WIDE.min;
    this.root.width = isWide
      ? Math.min(WORDS.max + WORDS.side, Math.floor(width * (1 - WIDE.part)))
      : width;
    this.root.justifyContent = isWide ? 'center' : 'flex-end';
    this.root.paddingRight = isWide ? WORDS.side : PADDING;
    this.#place.height = Math.min(
      this.#insert?.words === undefined ? INSERT.max : INSERT.belowWords,
      Math.floor(height * INSERT.part),
    );
  }

  /** Another theme, while an insert shows. The next page brings its own colors. */
  public repaint(theme: Theme, steps: readonly Span[]): void {
    this.#theme = theme;
    this.#list.repaint(theme);
    this.#steps.content = toStyledText(steps);
    this.#showWords(this.#insert?.words);
    this.#showKeys(this.#keyText);
  }

  /** `steps` stands over the title. */
  public show(page: Page, steps: readonly Span[]): void {
    this.clear();
    const { body, chosen, keys, rows } = page;
    this.#steps.content = toStyledText(steps);
    this.#showWords(page, body);
    this.#list.show(rows, chosen);
    this.#list.height = countLines(rows);
    this.#about.visible = rows.some((row) => row.about !== undefined);
    this.#describe(this.#list.chosen);
    this.#showKeys(keys);
  }

  /** Shows something else in the place of the choices. */
  public insert(insert: Insert, steps?: readonly Span[]): void {
    this.clear();
    this.#insert = insert;
    this.#place.add(insert.root);
    this.fit();
    this.#showInsert(true);
    this.#showWords(insert.words);
    if (steps !== undefined) {
      this.#steps.content = toStyledText(steps);
    }
    this.#showKeys(insert.keys ?? '');
  }

  public clear(): void {
    this.#insert?.root.destroyRecursively();
    this.#insert = undefined;
    this.#showInsert(false);
  }

  public press(key: KeyEvent): boolean {
    if (this.#insert !== undefined) {
      return this.#insert.press(key);
    }
    if (key.name === 'up' || key.name === 'down') {
      this.#list.move(key.name === 'up' ? -1 : 1);
    } else if (key.name === 'return') {
      this.#list.accept();
    } else {
      return false;
    }
    return true;
  }

  #describe(row: Row | undefined): void {
    const color = inkOf(this.#theme, STRENGTH.quiet);
    this.#about.content = toStyledText([{ color, text: row?.about ?? '' }]);
  }

  #showInsert(isInsert: boolean): void {
    if (isInsert) {
      this.#about.visible = false;
    }
    this.#place.visible = isInsert;
    this.#words.visible = !isInsert || this.#insert?.words !== undefined;
    this.#list.visible = !isInsert;
  }

  #showWords(words: Insert['words'], body: readonly Span[] = []): void {
    if (words !== undefined) {
      this.#words.content = toStyledText([
        { color: inkOf(this.#theme), isBold: true, text: `${words.title}\n` },
        { color: inkOf(this.#theme, STRENGTH.quiet), text: words.intro },
        ...(body.length > 0 ? [{ color: inkOf(this.#theme), text: '\n\n' }, ...body] : []),
      ]);
    }
  }

  #showKeys(text: string): void {
    this.#keyText = text;
    this.#keys.content = toStyledText([{ color: inkOf(this.#theme, STRENGTH.faint), text }]);
  }
}

/** A group has its name, and an empty line above it when it is not the first. */
function countLines(rows: readonly Row[]): number {
  let lines = rows.length;
  for (const [index, { group }] of rows.entries()) {
    const before = rows[index - 1]?.group;
    if (group !== before) {
      lines += (group === undefined ? 0 : 1) + (index === 0 ? 0 : 1);
    }
  }
  return Math.max(1, lines);
}
