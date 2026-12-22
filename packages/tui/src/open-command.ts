import type { Backend, ModelChoice } from "./backend.ts";
import type { CommandName } from "./commands.ts";
import { openModels } from "./model-panel.ts";
import type { PanelHost } from "./panel.ts";
import { openSessions } from "./session-panel.ts";
import type { SessionView } from "./session-view.ts";
import type { Stage } from "./stage.ts";
import type { Talk } from "./talk.ts";
import { createChanges, createHelp, createLog, TextPanel } from "./text-panel.ts";
import { ThemePanel } from "./theme-panel.ts";

/** What a slash command can do. */
export interface CommandHost extends PanelHost {
  readonly backend: Backend;
  readonly stage: Stage;
  readonly view: SessionView;
  readonly talk: Talk;
  readonly model: { readonly id: string };
  readonly startSession: (id?: string) => Promise<void>;
  readonly useModel: (model: ModelChoice) => Promise<void>;
  readonly save: () => Promise<void>;
  readonly leave: () => void;
}

export function openCommand(command: CommandName, host: CommandHost): void {
  switch (command) {
    case "theme": {
      openThemes(host);
      break;
    }
    case "model": {
      void openModels(host, {
        backend: host.backend,
        current: host.model.id,
        onUse: host.useModel,
      });
      break;
    }
    case "changes":
    case "help":
    case "log": {
      openText(command, host);
      break;
    }
    case "details": {
      host.view.chat.toggleDetails();
      break;
    }
    case "sessions": {
      void openSessions(host, host.backend, host.startSession);
      break;
    }
    case "new": {
      host.close();
      void host.startSession();
      break;
    }
    case "exit": {
      host.leave();
      break;
    }
  }
}

function openText(command: "changes" | "help" | "log", host: CommandHost): void {
  const { items } = host.talk.transcript;
  const { content, title } = {
    changes: { content: createChanges(items), title: "Changes" },
    help: { content: createHelp, title: "Keys" },
    log: { content: createLog(items), title: "Log" },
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
