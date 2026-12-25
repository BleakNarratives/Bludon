import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openModels } from './model-panel.ts';
import { openMachine } from './open-machine.ts';
import { openText } from './open-text.ts';
import { isWork, openWork } from './open-work.ts';
import { openSessionList } from './session-lists.ts';
import { ThemePanel } from './theme-panel.ts';

export type { CommandHost } from './command-host.ts';

export function openCommand(command: CommandName, host: CommandHost): void {
  if (isWork(command)) {
    openWork(command, host);
    return;
  }
  switch (command) {
    case 'theme': {
      openThemes(host);
      break;
    }
    case 'model': {
      void openModels(host, {
        backend: host.backend,
        current: host.model.id,
        onUse: host.useModel,
      });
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
    case 'sessions': {
      openSessionList(command, host);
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
