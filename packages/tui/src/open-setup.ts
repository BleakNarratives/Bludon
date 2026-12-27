import type { CommandHost } from './command-host.ts';

/** The engine knows the order only by this word. */
const ORDER = '/setup';

export interface SetupBackend {
  /** Where an agent can write a recipe and try it. Rejects when there is no such place. */
  readonly findSetupPlace: () => Promise<string>;
  /** Empty when the project has none. */
  readonly readRecipe: () => Promise<string>;
  /** Gives true when the developer should hear of `/setup`. That is once for each project. */
  readonly takeSetupHint: () => Promise<boolean>;
}

/** Lets an agent write the recipe of the project, in a new session with a container. */
export async function setUp(host: CommandHost): Promise<void> {
  const { backend, view } = host;
  try {
    const place = await backend.findSetupPlace();
    const before = await backend.readRecipe();
    host.close();
    void host.startSession();
    const { talk } = host;
    talk.startIn(place);
    await talk.say(ORDER);
    const after = await backend.readRecipe();
    if (after !== '' && after !== before) {
      talk.transcript.note(
        'The recipe is in .udon/environment.yaml, for new sessions of this project.',
      );
    }
  } catch (error) {
    host.talk.transcript.note(error instanceof Error ? error.message : String(error), true);
  }
  view.chat.update();
}

/** A project without a recipe works in the folder of the developer. They hear once what helps. */
async function hintAtSetup({ backend, talk, view }: CommandHost): Promise<void> {
  try {
    if (await backend.takeSetupHint()) {
      talk.transcript.note(
        'This project has no recipe, so agents work right in your folder. /setup lets one write it.',
      );
      view.chat.update();
    }
  } catch {
    // The next start tries again.
  }
}

/** The developer does not wait for this, and it can fail in peace. */
export function prepareStart(host: CommandHost): void {
  void cleanUp(host);
  void hintAtSetup(host);
}

/** Old sandboxes take room. */
async function cleanUp({ backend, view }: CommandHost): Promise<void> {
  try {
    const { length } = await backend.cleanUp();
    if (length > 0) {
      view.tell(`${length} old with work: /clean`);
    }
  } catch {
    // The next start tries again.
  }
}
