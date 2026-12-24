import { Renderable } from '@opentui/core';
import type { MouseEvent, OptimizedBuffer, RenderContext } from '@opentui/core';

import type { CommandName } from './commands.ts';
import { drawSpan } from './text.ts';
import { inkOf, tintOf } from './theme.ts';
import type { Role, Theme } from './theme.ts';

export interface Label {
  /** Shows only when the terminal has a font for it. */
  readonly icon?: string | undefined;
  readonly text: string;
  /** What a click opens. */
  readonly command?: CommandName;
  readonly role: Role;
  /** A limit fills its own label. */
  readonly percent?: number;
}

const PADDING = 2;
const SIDES = 2;
const FULL_PERCENT = 100;
const HIGH_PERCENT = 80;
const GROUND = { dark: 0.5, empty: 0.13, filled: 0.46, plain: 0.3 } as const;

/** The labels under the message box. Their colors are backgrounds, because some terminals change the color of text. */
export class Status extends Renderable {
  readonly #onCommand: (command: CommandName) => void;
  #theme: Theme;
  #labels: readonly Label[] = [];

  public constructor(
    context: RenderContext,
    theme: Theme,
    onCommand: (command: CommandName) => void,
  ) {
    super(context, { flexShrink: 0, height: 1, maxWidth: '100%', visible: false, width: 0 });
    this.#theme = theme;
    this.#onCommand = onCommand;
  }

  public show(all: readonly Label[], hasIcons: boolean): void {
    const labels = hasIcons ? all : all.map((label) => ({ ...label, icon: undefined }));
    if (!Bun.deepEquals(labels, this.#labels)) {
      this.#labels = labels;
      this.visible = labels.length > 0;
      this.width = labels.reduce((sum, label) => sum + widthOf(label) + 1, -1);
      this.requestRender();
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override onMouseEvent({ type, x: column }: MouseEvent): void {
    if (type !== 'down') {
      return;
    }
    let right = this.screenX;
    const touched = this.#labels.find((label) => {
      const left = right;
      right += widthOf(label) + 1;
      return column >= left && column < right - 1;
    });
    if (touched?.command !== undefined) {
      this.#onCommand(touched.command);
    }
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    let left = this.screenX;
    for (const label of this.#labels) {
      const width = widthOf(label);
      if (left + width > this.screenX + this.width) {
        break;
      }
      this.#draw(buffer, label, left);
      left += width + 1;
    }
  }

  #draw(buffer: OptimizedBuffer, label: Label, left: number): void {
    const { percent, role } = label;
    const width = widthOf(label);
    const color = (percent ?? 0) >= HIGH_PERCENT ? 'asks' : role;
    const ground = { ...this.#theme.colors, ink: this.#theme.ground };
    buffer.fillRect(
      left,
      this.screenY,
      width,
      1,
      tintOf({ ...this.#theme, colors: ground }, GROUND.dark),
    );
    if (percent === undefined) {
      buffer.fillRect(left, this.screenY, width, 1, tintOf(this.#theme, GROUND.plain, color));
    } else {
      const filled = Math.min(width, Math.max(1, Math.round((width * percent) / FULL_PERCENT)));
      buffer.fillRect(left, this.screenY, filled, 1, tintOf(this.#theme, GROUND.filled, color));
      const empty = tintOf(this.#theme, GROUND.empty, color);
      buffer.fillRect(left + filled, this.screenY, width - filled, 1, empty);
    }
    const point = { column: left + PADDING, row: this.screenY };
    drawSpan(buffer, point, {
      color: inkOf(this.#theme),
      isBold: percent === undefined,
      text: textOf(label),
    });
  }
}

function textOf({ icon, text }: Label): string {
  return icon === undefined ? text : `${icon} ${text}`;
}

function widthOf(label: Label): number {
  return textOf(label).length + SIDES * PADDING;
}
