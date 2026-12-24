import { BoxRenderable, TextRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { Face, FACE_HEIGHT } from './face.ts';
import { toStyledText } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const GAP = 3;
const TITLE_TOP = 3;

/** The bowl, with the name and two lines next to it. */
export class Logo {
  public readonly root: BoxRenderable;
  public readonly face: Face;
  readonly #title: TextRenderable;
  #theme: Theme;
  #text = '';

  public constructor(context: RenderContext, theme: Theme) {
    this.#theme = theme;
    this.root = new BoxRenderable(context, {
      columnGap: GAP,
      flexDirection: 'row',
      flexShrink: 0,
      height: FACE_HEIGHT,
      width: '100%',
    });
    this.face = new Face(context, theme);
    this.#title = new TextRenderable(context, {
      flexShrink: 1,
      marginTop: TITLE_TOP,
      truncate: true,
      wrapMode: 'none',
    });
    this.root.add(this.face);
    this.root.add(this.#title);
  }

  /** The version, and what stands in the lines under it. */
  public setText(version: string, lines: readonly string[]): void {
    this.#text = ` ${[version, ...lines].join('\n')}`;
    this.#draw();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.face.repaint(theme);
    this.#draw();
  }

  #draw(): void {
    this.#title.content = toStyledText([
      { color: inkOf(this.#theme), isBold: true, text: 'Udon' },
      { color: inkOf(this.#theme, STRENGTH.quiet), text: this.#text },
    ]);
  }
}
