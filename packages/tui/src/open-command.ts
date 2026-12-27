import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openModels } from './model-panel.ts';
import { openMachine } from './open-machine.ts';
import { openText } from './open-text.ts';
import { isWork, openWork } from './open-work.ts';
import { openServices } from './service-panel.ts';
import { openSessionList } from './session-lists.ts';
import { rename } from './session-name.ts';
import { ThemePanel } from './theme-panel.ts';

export type { CommandHost } from './command-host.ts';

export function openCommand(command: CommandName, host: CommandHost, rest?: string): void {
  if (isWork(command)) {
    openWork(command, host);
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
    case 'changes':
    case 'help':
    case 'log':
    case 'note': {
      openText(command, host);
      break;
    }
    case 'ports':
    case 'sandbox': {
      openMachine(command, host);
      break;
    }
    case 'details': {
      host.view.chat.toggleDetails();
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

/** Old sandboxes take room. The developer does not wait for this, and it can fail in peace. */
export async function cleanUp({ backend, view }: CommandHost): Promise<void> {
  try {
    const { length } = await backend.cleanUp();
    if (length > 0) {
      view.tell(`${length} old with work: /clean`);
    }
  } catch {
    // The next start tries again.
  }
}

function useSessions(
  command: 'agents' | 'rename' | 'sessions',
  host: CommandHost,
  rest: string | undefined,
): void {
  if (command === 'rename') {
    void rename(host, rest);
  } else {
    openSessionList(command, host);
  }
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
