import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openModels } from './model-panel.ts';
import { openMachine } from './open-machine.ts';
import { openText } from './open-text.ts';
import { openWork } from './open-work.ts';
import { openSessionList } from './session-lists.ts';
import { ThemePanel } from './theme-panel.ts';

export type { CommandHost } from './command-host.ts';

export function openCommand(command: CommandName, host: CommandHost): void {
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
    case 'apply':
    case 'check':
    case 'clean':
    case 'decisions':
    case 'questions': {
      openWork(command, host);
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
    case 'new': {
      host.close();
      void host.startSession();
      break;
    }
    case 'background':
    case 'exit': {
      leave(command, host);
      break;
    }
  }
}

function leave(command: 'background' | 'exit', host: CommandHost): void {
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
