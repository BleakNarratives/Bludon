import type { Backend, ModelChoice } from './backend.ts';
import type { Ending } from './end-talk.ts';
import type { ModeSwitch } from './mode.ts';
import type { PanelHost } from './panel.ts';
import type { Questions } from './questions.ts';
import type { SessionView } from './session-view.ts';
import type { Sharing } from './sharing.ts';
import type { Stage } from './stage.ts';
import type { Talk } from './talk.ts';

/** What a slash command can do. */
export interface CommandHost extends PanelHost {
  readonly backend: Backend;
  readonly panels: {
    readonly mode: ModeSwitch;
    readonly questions: Questions;
    readonly sharing: Sharing;
  };
  readonly stage: Stage;
  readonly view: SessionView;
  readonly talk: Talk;
  readonly model: { readonly id: string; readonly name: string };
  readonly startSession: (id?: string) => Promise<void>;
  readonly useModel: (model: ModelChoice) => Promise<void>;
  readonly copy: (text: string) => Promise<void>;
  readonly save: () => Promise<void>;
  readonly leave: (how: Ending) => void;
}
