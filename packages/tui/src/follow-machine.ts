import { setTimeout as wait } from 'node:timers/promises';

import type { MachineState } from './machine-view.ts';
import type { Panel, PanelHost } from './panel.ts';
import type { Talk } from './talk.ts';

const LOOK_MS = 2000;

/** Opens a panel, and asks the machine again and again as long as the developer looks. */
export async function followMachine(
  host: PanelHost,
  talk: Talk,
  panel: Panel & { readonly show: (state: MachineState) => void },
): Promise<void> {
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
