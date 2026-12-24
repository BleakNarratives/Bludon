import type { CommandHost } from './command-host.ts';
import { openPlaces } from './move-panel.ts';
import { openPorts } from './ports-panel.ts';
import { openSandbox } from './sandbox-panel.ts';

/** Opens what belongs to the machine of the session. */
export function openMachine(command: 'ports' | 'sandbox', host: CommandHost): void {
  if (command === 'ports') {
    void openPorts(host);
  } else {
    openSandboxes(host);
  }
}

/** The list comes first, like for the models. The place in use opens its machine. */
function openSandboxes(host: CommandHost): void {
  void openPlaces(host, () => {
    void openSandbox(host, host.talk, {
      onCopy: (text) => {
        void host.copy(text);
      },
      onMove: () => {
        openSandboxes(host);
      },
      onPorts: () => {
        void openPorts(host);
      },
    });
  });
}
