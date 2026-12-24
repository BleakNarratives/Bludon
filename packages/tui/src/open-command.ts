import type { CommandHost } from './command-host.ts';
import type { CommandName } from './commands.ts';
import { openDelivery } from './delivery-panel.ts';
import { openModels } from './model-panel.ts';
import { openPlaces } from './move-panel.ts';
import { openOldWork } from './old-work-panel.ts';
import { openQuestions, openSessions } from './open-lists.ts';
import { openSandbox } from './sandbox-panel.ts';
import { createChanges, createHelp, createLog, TextPanel } from './text-panel.ts';
import { ThemePanel } from './theme-panel.ts';

export type { CommandHost } from './command-host.ts';

async function openServer({ backend, talk }: CommandHost, port: number): Promise<void> {
  const localPort = await talk.openPort(port);
  if (localPort !== undefined) {
    await backend.openUrl(`http://localhost:${localPort}`);
  }
}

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
    case 'log': {
      openText(command, host);
      break;
    }
    case 'apply':
    case 'clean':
    case 'questions': {
      openFiles(command, host);
      break;
    }
    case 'sandbox': {
      openSandboxes(host);
      break;
    }
    case 'details': {
      host.view.chat.toggleDetails();
      break;
    }
    case 'sessions': {
      void openSessions(host, host.backend, host.startSession);
      break;
    }
    case 'new': {
      host.close();
      void host.startSession();
      break;
    }
    case 'exit': {
      host.leave();
      break;
    }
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
      onOpen: (port) => {
        void openServer(host, port);
      },
    });
  });
}

function openFiles(command: 'apply' | 'clean' | 'questions', host: CommandHost): void {
  if (command === 'apply') {
    void openDelivery(host, host.talk);
  } else if (command === 'clean') {
    void openOldWork(host);
  } else {
    openQuestions(host, host.talk);
  }
}

function openText(command: 'changes' | 'help' | 'log', host: CommandHost): void {
  const { items } = host.talk.transcript;
  const { content, title } = {
    changes: { content: createChanges(items), title: 'Changes' },
    help: { content: createHelp, title: 'Keys' },
    log: { content: createLog(items), title: 'Log' },
  }[command];
  host.open(new TextPanel(host.context, host.theme, { content, title }));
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
