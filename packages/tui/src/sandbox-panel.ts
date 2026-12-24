import { setTimeout as wait } from 'node:timers/promises';

import type { KeyEvent, Renderable, RenderContext } from '@opentui/core';

import { MachineView } from './machine-view.ts';
import type { MachineEvents, MachineState } from './machine-view.ts';
import { Frame } from './panel.ts';
import type { Panel, PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';
import type { Theme } from './theme.ts';

const LOOK_MS = 2000;

export interface SandboxPanelEvents extends MachineEvents {
  /** The developer wants another place. */
  readonly onMove: () => void;
}

/** Shows where the session works. The developer can write while it is open. */
class SandboxPanel implements Panel {
  public readonly root: Renderable;
  public readonly ownsKeys = false;
  readonly #frame: Frame;
  readonly #view: MachineView;

  readonly #onMove: () => void;

  public constructor(
    context: RenderContext,
    theme: Theme,
    { onMove, ...events }: SandboxPanelEvents,
  ) {
    this.#onMove = onMove;
    this.#frame = new Frame(context, theme, {
      keys: 'ctrl+g goes to another place   esc closes',
      title: 'Sandbox',
    });
    this.#view = new MachineView(context, theme, events);
    this.#frame.body.add(this.#view);
    this.root = this.#frame.root;
  }

  public show(state: MachineState): void {
    this.#view.show(state);
  }

  /** The developer can write a message while this is open, so a plain letter is no key. */
  public press({ ctrl, name }: KeyEvent): boolean {
    const isMove = ctrl && name === 'g';
    if (isMove) {
      this.#onMove();
    }
    return isMove;
  }

  public repaint(theme: Theme): void {
    this.#frame.repaint(theme);
    this.#view.repaint(theme);
  }

  public close(): void {
    this.root.destroyRecursively();
  }
}

/** Asks the machine again and again, as long as the developer looks. */
export async function openSandbox(
  host: PanelHost,
  talk: Talk,
  events: SandboxPanelEvents,
): Promise<void> {
  const panel = new SandboxPanel(host.context, host.theme, events);
  host.open(panel);
  panel.show(talk.machine);
  while (host.isOpen(panel)) {
    const isThere = await talk.lookAtMachine();
    if (!host.isOpen(panel)) {
      break;
    }
    if (!isThere) {
      // The chat says why.
      host.close();
      break;
    }
    panel.show(talk.machine);
    await wait(LOOK_MS, undefined, { ref: false });
  }
}
