import { BoxRenderable, InputRenderable, InputRenderableEvents } from '@opentui/core';
import type { KeyEvent, RenderContext } from '@opentui/core';

import { List } from './list.ts';
import type { Row } from './list.ts';
import { PANEL_PADDING } from './panel.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const PAGE = 10;

export interface FinderEvents {
  readonly onChoose: (row: Row) => void;
  /** Tells which row is chosen now, before the developer accepts it. */
  readonly onMove?: (row: Row) => void;
  /** What stands there when there are no rows. */
  readonly empty?: string;
  /** No row fits the search. */
  readonly onEmpty?: () => void;
}

/** A list with a search. The developer types, and only the rows that fit stay. */
export class Finder {
  public readonly root: BoxRenderable;
  readonly #input: InputRenderable;
  readonly #list: List;
  readonly #onMove: FinderEvents['onMove'];
  readonly #onEmpty: FinderEvents['onEmpty'];
  #rows: readonly Row[] = [];
  /** What the search looks at, for each row. A conversation can be long, so this is done once. */
  #texts: ReadonlyMap<string, string> | undefined;

  public constructor(context: RenderContext, theme: Theme, events: FinderEvents) {
    this.#onMove = events.onMove;
    this.#onEmpty = events.onEmpty;
    this.root = new BoxRenderable(context, { flexGrow: 1, flexShrink: 1, width: '100%' });
    this.#input = new InputRenderable(context, {
      backgroundColor: 'transparent',
      flexShrink: 0,
      focusedBackgroundColor: 'transparent',
      marginBottom: 1,
      marginLeft: PANEL_PADDING,
      marginRight: PANEL_PADDING,
      placeholder: 'Search',
    });
    this.#input.on(InputRenderableEvents.INPUT, () => {
      this.#filter(this.#list.chosen?.id);
      if (this.#list.chosen === undefined) {
        this.#onEmpty?.();
      } else {
        this.#onMove?.(this.#list.chosen);
      }
    });
    this.#list = new List(context, theme, events);
    this.#list.empty = events.empty ?? this.#list.empty;
    this.root.add(this.#input);
    this.root.add(this.#list);
    this.repaint(theme);
  }

  public get chosen(): Row | undefined {
    return this.#list.chosen;
  }

  public get count(): number {
    return this.#list.count;
  }

  public show(rows: readonly Row[], chosenId?: string): void {
    this.#rows = rows;
    this.#texts = undefined;
    this.#filter(chosenId);
  }

  public focus(): void {
    this.#input.focus();
  }

  public blur(): void {
    this.#input.blur();
  }

  public press({ name }: KeyEvent): boolean {
    switch (name) {
      case 'up':
      case 'down': {
        this.#list.move(name === 'up' ? -1 : 1);
        return true;
      }
      case 'pageup':
      case 'pagedown': {
        this.#list.move(name === 'pageup' ? -PAGE : PAGE);
        return true;
      }
      case 'return': {
        this.#list.accept();
        return true;
      }
      default: {
        return false;
      }
    }
  }

  public repaint(theme: Theme): void {
    this.#list.repaint(theme);
    this.#input.textColor = inkOf(theme);
    this.#input.focusedTextColor = inkOf(theme);
    this.#input.placeholderColor = inkOf(theme, STRENGTH.faint);
    this.#input.cursorColor = inkOf(theme);
  }

  #filter(chosenId: string | undefined): void {
    if (this.#input.value === '') {
      this.#list.show(this.#rows, chosenId);
      return;
    }
    const words = simplify(this.#input.value).split(' ');
    this.#texts ??= new Map(this.#rows.map((row) => [row.id, describe(row)]));
    const texts = this.#texts;
    this.#list.show(
      this.#rows.filter(({ id }) => {
        const text = texts.get(id) ?? '';
        return words.every((word) => text.includes(word));
      }),
      chosenId,
    );
  }
}

function describe({ group = '', hidden = '', hint = '', text }: Row): string {
  return simplify(`${text} ${hint} ${group} ${hidden}`);
}

/** "rose" finds "Rosé". */
function simplify(text: string): string {
  return text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase();
}
