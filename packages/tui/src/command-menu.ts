import { BoxRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { findCommands, readCommand } from './commands.ts';
import type { CommandName } from './commands.ts';
import { List } from './list.ts';
import type { Theme } from './theme.ts';

export { readOwnCommand } from './commands.ts';

export interface CommandMenuEvents {
  /** `rest` is what stands behind the command. */
  readonly onCommand: (command: CommandName, rest?: string) => void;
  /** Changes what stands in the message box. */
  readonly onWrite: (text: string) => void;
}

/** The commands that fit what the developer types after the slash. */
export class CommandMenu {
  public readonly root: BoxRenderable;
  readonly #list: List;
  readonly #events: CommandMenuEvents;

  public constructor(context: RenderContext, theme: Theme, events: CommandMenuEvents) {
    this.#events = events;
    this.#list = new List(context, theme, {
      onChoose: ({ id }) => {
        events.onWrite('');
        this.run(`/${id}`);
      },
    });
    this.root = new BoxRenderable(context, { flexShrink: 0, visible: false, width: '100%' });
    this.root.add(this.#list);
  }

  public get isOpen(): boolean {
    return this.root.visible;
  }

  public repaint(theme: Theme): void {
    this.#list.repaint(theme);
  }

  public show(text: string): void {
    const commands = findCommands(text);
    this.root.visible = commands !== undefined;
    this.root.height = Math.max(1, commands?.length ?? 0);
    this.#list.show(
      (commands ?? []).map(({ hint, name }) => ({ detail: hint, id: name, text: `/${name}` })),
    );
  }

  /** Gives false when the text is no command. */
  public run(text: string): boolean {
    const command = readCommand(text);
    if (command !== undefined) {
      this.#events.onCommand(command.name, command.rest);
    }
    return command !== undefined;
  }

  /** Gives true when the menu used the key. */
  public press(name: string): boolean {
    if (!this.isOpen) {
      return false;
    }
    switch (name) {
      case 'up':
      case 'down': {
        this.#list.move(name === 'up' ? -1 : 1);
        return true;
      }
      case 'tab': {
        this.#events.onWrite(`/${this.#list.chosen?.id ?? ''}`);
        return true;
      }
      case 'escape': {
        this.#events.onWrite('');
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
}
