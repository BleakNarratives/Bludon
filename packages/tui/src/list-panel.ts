import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { Finder } from './finder.ts';
import type { FinderEvents } from './finder.ts';
import type { Row } from './list.ts';
import { Frame } from './panel.ts';
import type { FrameText, Panel } from './panel.ts';
import type { Theme } from './theme.ts';

/** A panel with one list, for example the models or the sessions. */
export class ListPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = true;
  public readonly isApproval: boolean;
  readonly #frame: Frame;
  readonly #finder: Finder;

  public constructor(
    context: RenderContext,
    theme: Theme,
    { isApproval = false, onChoose, ...text }: FinderEvents & FrameText & Pick<Panel, 'isApproval'>,
  ) {
    this.isApproval = isApproval;
    this.#frame = new Frame(context, theme, text);
    this.#finder = new Finder(context, theme, { onChoose });
    this.#frame.body.add(this.#finder.root);
    this.root = this.#frame.root;
  }

  public show(rows: readonly Row[], chosenId?: string): void {
    this.#finder.show(rows, chosenId);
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
  }

  public close(): void {
    this.root.destroyRecursively();
  }
}
