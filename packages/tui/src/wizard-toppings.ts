import type { Stage } from './stage.ts';
import type { Span } from './text.ts';
import { inkOf } from './theme.ts';
import type { Choice, Topping, WizardBackend } from './wizard-backend.ts';
import type { WizardDialogs } from './wizard-dialogs.ts';
import { BACK, GO, KEYS, STATES, writeProblem } from './wizard-pages.ts';
import type { Page } from './wizard-view.ts';

export interface WizardToppingsOptions {
  readonly backend: Pick<WizardBackend, 'connectChoice' | 'installChoice' | 'listToppings'>;
  readonly dialogs: Pick<WizardDialogs, 'askKey' | 'openServices'>;
  readonly show: (page: Page) => void;
  readonly stage: Pick<Stage, 'theme'>;
}

/** An answer that needs something first. */
interface Asked {
  readonly choice: Choice;
  readonly topping: Topping;
}

const TITLE = 'The toppings: what the agent can use';

/** The step with many small questions. All have a usual answer, so enter alone goes on. */
export class WizardToppings {
  readonly #options: WizardToppingsOptions;
  readonly #changed = new Map<string, string>();
  #place: string | null = null;
  #toppings: readonly Topping[] = [];
  /** The id of the question whose answers show now. */
  #opened: string | undefined;
  /** Waits for a yes, because Udon has to install it. */
  #asked: Asked | undefined;

  public constructor(options: WizardToppingsOptions) {
    this.#options = options;
  }

  /** Only what the developer could see counts. */
  public get answers(): Readonly<Record<string, string>> {
    return Object.fromEntries(this.#toppings.map((one) => [one.id, this.#answerOf(one)]));
  }

  public async open(place: string | null): Promise<Page> {
    this.#place = place;
    this.#opened = undefined;
    this.#asked = undefined;
    await this.#load();
    return this.#createList();
  }

  /** Gives false when the developer leaves this step. */
  public goBack(): boolean {
    const { show } = this.#options;
    const topping = this.#find(this.#opened);
    if (topping === undefined) {
      return false;
    }
    if (this.#asked === undefined) {
      this.#opened = undefined;
      show(this.#createList(topping.id));
    } else {
      const { id } = this.#asked.choice;
      this.#asked = undefined;
      show(this.#createQuestion(topping, id));
    }
    return true;
  }

  /** Gives true when all answers are fine. */
  public async choose(id: string): Promise<boolean> {
    if (this.#asked !== undefined) {
      await (id === GO ? this.#install(this.#asked) : this.goBack());
      return false;
    }
    const topping = this.#find(this.#opened);
    if (topping !== undefined) {
      await this.#answer(topping, id);
      return false;
    }
    const next = this.#find(id);
    if (next?.isServices === true) {
      await this.#options.dialogs.openServices();
      await this.#load();
      this.#options.show(this.#createList(id));
    } else if (next !== undefined) {
      this.#openQuestion(next);
    }
    return id === GO;
  }

  async #load(): Promise<void> {
    this.#toppings = await this.#options.backend.listToppings(this.#place);
  }

  #find(id: string | undefined): Topping | undefined {
    return this.#toppings.find((one) => one.id === id);
  }

  #answerOf({ chosen, id }: Topping): string {
    return this.#changed.get(id) ?? chosen;
  }

  #openQuestion(topping: Topping): void {
    const { choices, id, isSwitch = false } = topping;
    const other = choices.find((one) => one.id !== this.#answerOf(topping));
    if (isSwitch && other !== undefined) {
      this.#take(topping, other);
      return;
    }
    this.#opened = id;
    this.#options.show(this.#createQuestion(topping, this.#answerOf(topping)));
  }

  #take({ id }: Topping, choice: Choice): void {
    this.#changed.set(id, choice.id);
    this.#opened = undefined;
    this.#asked = undefined;
    this.#options.show(this.#createList(id));
  }

  async #answer(topping: Topping, id: string): Promise<void> {
    const { backend, dialogs, show } = this.#options;
    const choice = topping.choices.find((one) => one.id === id);
    if (choice === undefined) {
      return;
    }
    if (isReady(choice)) {
      this.#take(topping, choice);
    } else if (choice.state === 'unconnected') {
      const isConnected = await dialogs.askKey(choice.name, async (key) =>
        backend.connectChoice(topping.id, id, key),
      );
      if (isConnected) {
        await this.#load();
        this.#take(topping, choice);
      } else {
        show(this.#createQuestion(topping, id));
      }
    } else if (choice.state === 'missing' && choice.command !== undefined) {
      this.#asked = { choice, topping };
      show(this.#createInstall(choice));
    } else {
      // The developer can have repaired it since the page opened.
      await this.#lookAgain(topping.id, id);
    }
  }

  async #install({ choice, topping }: Asked): Promise<void> {
    const { backend, show } = this.#options;
    show({
      body: this.#writeCommand(choice),
      intro: 'It runs now. This can take some minutes.',
      keys: 'ctrl+c leaves Udon',
      rows: [],
      title: `Installs ${choice.name}`,
    });
    this.#asked = undefined;
    await backend.installChoice(topping.id, choice.id);
    await this.#lookAgain(topping.id, choice.id);
  }

  /** Takes the answer when it is ready now, and else says what is missing. */
  async #lookAgain(toppingId: string, choiceId: string): Promise<void> {
    await this.#load();
    const topping = this.#find(toppingId);
    const choice = topping?.choices.find((one) => one.id === choiceId);
    if (topping === undefined || choice === undefined) {
      return;
    }
    if (isReady(choice)) {
      this.#take(topping, choice);
      return;
    }
    const { help = `${choice.name} is not ready.` } = choice;
    this.#options.show(this.#createQuestion(topping, choiceId, help));
  }

  #createList(chosen = GO): Page {
    return {
      body: [],
      chosen,
      intro: 'A bowl is good without them, and better with the right ones. This is how it is now:',
      keys: KEYS.next,
      rows: [
        { id: GO, text: 'Sprinkle them on' },
        ...this.#toppings.map((topping) => {
          const answer = this.#answerOf(topping);
          return {
            detail: topping.choices.find(({ id }) => id === answer)?.name ?? answer,
            group: topping.group,
            id: topping.id,
            text: topping.name,
          };
        }),
      ],
      title: TITLE,
    };
  }

  #createQuestion({ choices, name }: Topping, chosen: string, problem = ''): Page {
    const { theme } = this.#options.stage;
    return {
      body: problem === '' ? [] : writeProblem(theme, problem),
      chosen,
      intro: 'You can change it later with udon init.',
      keys: KEYS.next,
      rows: choices.map((one) => ({
        about: one.about,
        hint:
          one.state === 'missing' && one.command !== undefined
            ? 'Udon can install it'
            : STATES[one.state],
        id: one.id,
        text: one.name,
      })),
      title: name,
    };
  }

  #createInstall(choice: Choice): Page {
    return {
      body: this.#writeCommand(choice),
      intro: `${choice.name} is not on this computer. After your yes, Udon runs this:`,
      keys: KEYS.next,
      rows: [
        { id: GO, text: 'Install it' },
        { id: BACK, text: 'Go back' },
      ],
      title: `Install ${choice.name}?`,
    };
  }

  #writeCommand({ command = '' }: Choice): readonly Span[] {
    return [{ color: inkOf(this.#options.stage.theme), text: command }];
  }
}

function isReady({ state }: Choice): boolean {
  return state === 'ready';
}
