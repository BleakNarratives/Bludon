import type { Backend, ModelChoice } from './backend.ts';
import type { PanelHost } from './panel.ts';
import type { SessionView } from './session-view.ts';
import type { Stage } from './stage.ts';
import type { Talk } from './talk.ts';

/** What a slash command can do. */
export interface CommandHost extends PanelHost {
  readonly backend: Backend;
  readonly stage: Stage;
  readonly view: SessionView;
  readonly talk: Talk;
  readonly model: { readonly id: string };
  readonly startSession: (id?: string) => Promise<void>;
  readonly useModel: (model: ModelChoice) => Promise<void>;
  readonly copy: (text: string) => Promise<void>;
  readonly save: () => Promise<void>;
  readonly leave: () => void;
  /** Leaves, and the agent finishes its work without a screen. */
  readonly leaveWorking: () => void;
}
