import { BoxRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import type { CommandName } from './commands.ts';
import { createMachineLabels, createSessionLabels } from './labels.ts';
import type { Standing } from './labels.ts';
import { Status } from './status.ts';
import type { Theme } from './theme.ts';

export type { Standing } from './labels.ts';

/**
 * What stands under the message box: the session on the left, and its machine on the right. In a
 * narrow terminal, the machine gets a line of its own, with an empty line between.
 */
export class StatusLines {
  public readonly root: BoxRenderable;
  readonly #session: Status;
  readonly #machine: Status;

  public constructor(
    context: RenderContext,
    theme: Theme,
    onCommand: (command: CommandName) => void,
  ) {
    this.root = new BoxRenderable(context, {
      columnGap: 1,
      flexDirection: 'row',
      flexShrink: 0,
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      // The hint on the edge of the message box is close.
      marginTop: 1,
      rowGap: 1,
      width: '100%',
    });
    this.#session = new Status(context, theme, onCommand);
    this.#machine = new Status(context, theme, onCommand);
    this.root.add(this.#session);
    this.root.add(this.#machine);
  }

  public show(standing: Standing): void {
    this.#session.show(createSessionLabels(standing), standing.hasIcons);
    this.#machine.show(createMachineLabels(standing), standing.hasIcons);
  }

  public repaint(theme: Theme): void {
    this.#session.repaint(theme);
    this.#machine.repaint(theme);
  }
}
