import { BoxRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { createMachineLabels, createSessionLabels } from './labels.ts';
import type { Standing } from './labels.ts';
import { Status } from './status.ts';
import type { Theme } from './theme.ts';

export type { Standing } from './labels.ts';

/** The lines under the message box: one for the session, and one for its machine when it has one. */
export class StatusLines {
  public readonly root: BoxRenderable;
  readonly #session: Status;
  readonly #machine: Status;

  public constructor(context: RenderContext, theme: Theme) {
    this.root = new BoxRenderable(context, { flexShrink: 0, width: '100%' });
    this.#session = new Status(context, theme);
    this.#machine = new Status(context, theme);
    this.root.add(this.#session);
    this.root.add(this.#machine);
  }

  public show(standing: Standing): void {
    this.#session.show(createSessionLabels(standing));
    this.#machine.show(createMachineLabels(standing));
  }

  public repaint(theme: Theme): void {
    this.#session.repaint(theme);
    this.#machine.repaint(theme);
  }
}
