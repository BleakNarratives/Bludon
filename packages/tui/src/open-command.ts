import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openModels } from './model-panel.ts';
import { openMachine } from './open-machine.ts';
import { isText, openText } from './open-text.ts';
import { isWork, openWork } from './open-work.ts';
import { openServices } from './service-panel.ts';
import { useSessions } from './session-lists.ts';
import { ThemePanel } from './theme-panel.ts';

export type { CommandHost } from './command-host.ts';
export { prepareStart } from './open-setup.ts';

export function openCommand(command: CommandName, host: CommandHost, rest?: string): void {
  if (isWork(command)) {
    openWork(command, host);
    return;
  }
  if (isText(command)) {
    openText(command, host);
    return;
  }
  switch (command) {
    case 'theme': {
      openThemes(host);
      break;
    }
    case 'mcp':
    case 'model': {
      openConnections(command, host);
      break;
    }
    case 'ports':
    case 'sandbox': {
      openMachine(command, host);
      break;
    }
    case 'agents':
    case 'rename':
    case 'sessions': {
      useSessions(command, host, rest);
      break;
    }
    case 'mode':
    case 'share': {
      openRights(command, host);
      break;
    }
    case 'background':
    case 'exit':
    case 'new': {
      endSession(command, host);
      break;
    }
  }
}

/** Opens what somebody typed. An agent or a guest at the screen cannot open all. */
export function useCommand(command: CommandName, host: CommandHost, rest?: string): void {
  const refusal = host.panels.sharing.refuse(command);
  if (refusal === undefined) {
    openCommand(command, host, rest);
  } else {
    host.view.tell(refusal);
  }
}

/** What the developer connects: models for the agent, and services that it can use. */
function openConnections(command: 'mcp' | 'model', host: CommandHost): void {
  if (command === 'mcp') {
    void openServices(host);
    return;
  }
  void openModels(host, {
    backend: host.backend,
    current: host.model.id,
    onUse: host.useModel,
  });
}

/** What the agents of this session may do, and who else may use it. */
function openRights(command: 'mode' | 'share', host: CommandHost): void {
  const { mode, sharing } = host.panels;
  if (command === 'mode') {
    mode.open(host);
  } else {
    sharing.toggle(host);
  }
}

function endSession(command: 'background' | 'exit' | 'new', host: CommandHost): void {
  if (command === 'new') {
    host.close();
    void host.startSession();
    return;
  }
  host.leave(command === 'background' ? 'goes on' : 'ends');
}

/** Each look shows at once. Esc brings the old one back. */
function openThemes(host: CommandHost): void {
  const { stage } = host;
  const before = stage.look;
  let isKept = false;
  const panel = new ThemePanel(host.context, host.theme, {
    look: before,
    onClose: () => {
      if (!isKept) {
        stage.show(before);
      }
    },
    onKeep: () => {
      isKept = true;
      host.close();
      void host.save();
    },
    onTry: (look) => {
      stage.show(look);
    },
    supported: stage.supported,
    themes: stage.themes,
  });
  host.open(panel);
}
