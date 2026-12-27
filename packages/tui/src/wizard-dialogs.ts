import type { KeyEvent, RenderContext } from '@opentui/core';

import { AskPanel } from './ask-panel.ts';
import type { KnownPlace } from './backend.ts';
import { Finder } from './finder.ts';
import { createModelMenu } from './model-menu.ts';
import type { Entry } from './model-menu.ts';
import { createServiceMenu } from './service-menu.ts';
import type { Stage } from './stage.ts';
import type { WizardBackend } from './wizard-backend.ts';
import type { WizardView } from './wizard-view.ts';

export interface WizardDialogsOptions {
  readonly backend: WizardBackend;
  readonly context: RenderContext;
  readonly stage: Pick<Stage, 'theme'>;
  readonly view: WizardView;
}

/** The questions inside a step: the list of all models, a sign-in, and the key of a sandbox. */
export class WizardDialogs {
  readonly #options: WizardDialogsOptions;
  #open: AskPanel | undefined;

  public constructor(options: WizardDialogsOptions) {
    this.#options = options;
  }

  /** Gives nothing when the developer goes back. `current` is the id of a model. */
  public async chooseModel(current: string): Promise<string | undefined> {
    const { backend } = this.#options;
    const { promise, resolve } = Promise.withResolvers<{ readonly id?: string }>();
    const show = async (): Promise<void> => {
      const entries = await createModelMenu({
        backend,
        current,
        onConnected: show,
        onUse: async ({ id }) => {
          resolve({ id });
          await promise;
        },
        openDialog: (title) => this.#ask(title, show),
      });
      this.#showEntries(entries, current, () => {
        resolve({});
      });
    };
    await show();
    const { id } = await promise;
    return id;
  }

  /** Lets the developer connect services, until they go back. */
  public async openServices(): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const show = async (): Promise<void> => {
      const entries = await createServiceMenu({
        backend: this.#options.backend,
        onChanged: show,
        openDialog: (title) => this.#ask(title, show),
      });
      this.#showEntries(entries, '', () => {
        resolve(true);
      });
    };
    await show();
    await promise;
  }

  /** Asks for the key of a place where a session can work. */
  public async connectPlace({ id, name }: KnownPlace): Promise<boolean> {
    return this.askKey(name, async (key) => this.#options.backend.connectPlace(id, key));
  }

  /** Asks for a key until `save` takes it. Gives false when the developer goes back. */
  public async askKey(title: string, save: (key: string) => Promise<void>): Promise<boolean> {
    const back = new AbortController();
    const dialog = this.#ask(title, () => {
      back.abort();
    });
    while (!back.signal.aborted) {
      try {
        const key = await dialog.ask({ isSecret: true, message: 'Your key' });
        await save(key.trim());
        return !back.signal.aborted;
      } catch (error) {
        this.#tell(dialog, error);
      }
    }
    return false;
  }

  /** Gives true when the text was a secret. */
  public paste(text: string): boolean {
    return this.#open?.paste(text) === true;
  }

  #showEntries(entries: readonly Entry[], current: string, onBack: () => void): void {
    const { context, stage, view } = this.#options;
    this.#open = undefined;
    const finder = new Finder(context, stage.theme, {
      onChoose: ({ id }) => {
        void this.#run(entries.find((entry) => entry.id === id));
      },
    });
    view.insert({
      keys: 'type to search   enter chooses   esc goes back',
      press: (key) => finder.press(key) || pressEscape(key, onBack),
      root: finder.root,
    });
    finder.show(entries, current);
    finder.focus();
  }

  async #run(entry: Entry | undefined): Promise<void> {
    try {
      await entry?.run();
    } catch (error) {
      this.#tell(this.#open, error);
    }
  }

  /** The developer may have gone back, and then the reason is known. */
  #tell(dialog: AskPanel | undefined, error: unknown): void {
    if (this.#open === dialog) {
      dialog?.tell(readProblem(error));
    }
  }

  #ask(title: string, goBack: () => unknown): AskPanel {
    const { context, stage, view } = this.#options;
    const dialog = new AskPanel(context, stage.theme, {
      onBack: () => {
        this.#open = undefined;
        // Whoever waits for the answer must know first that the developer went back.
        void goBack();
        dialog.stop();
      },
      title,
    });
    this.#open = dialog;
    view.insert({ press: (key) => dialog.press(key), root: dialog.root });
    return dialog;
  }
}

export function readProblem(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function pressEscape({ name }: KeyEvent, goBack: () => void): boolean {
  if (name === 'escape') {
    goBack();
  }
  return name === 'escape';
}
