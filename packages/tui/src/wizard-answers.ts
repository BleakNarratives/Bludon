import type { Stage } from './stage.ts';
import type { Levels, WizardBackend, WizardChoices } from './wizard-backend.ts';
import type { WizardDialogs } from './wizard-dialogs.ts';
import {
  createFirePage,
  createFleetPage,
  createModelsPage,
  createProjectPage,
  GO,
  LEVELS,
} from './wizard-pages.ts';
import type { Level, StepName } from './wizard-pages.ts';
import { WizardPlace } from './wizard-place.ts';
import { WizardToppings } from './wizard-toppings.ts';
import type { Page } from './wizard-view.ts';

export interface WizardAnswersOptions {
  readonly backend: WizardBackend;
  readonly dialogs: WizardDialogs;
  readonly show: (page: Page) => void;
  readonly stage: Pick<Stage, 'theme'>;
}

/** What the developer answered so far, and the page of each step. */
export class WizardAnswers {
  readonly #options: WizardAnswersOptions;
  readonly #place: WizardPlace;
  readonly #toppings: WizardToppings;
  #fleet: string;
  #levels: Levels | undefined;

  public constructor(options: WizardAnswersOptions) {
    this.#options = options;
    this.#fleet = options.backend.fleet.chosen;
    this.#place = new WizardPlace(options);
    this.#toppings = new WizardToppings(options);
  }

  public get choices(): WizardChoices {
    return {
      fleet: this.#fleet,
      levels: this.#levels,
      place: this.#place.answer,
      theme: this.#options.stage.theme.name,
      toppings: this.#toppings.answers,
    };
  }

  public async open(name: StepName | undefined, chosen?: string): Promise<Page> {
    const { backend, stage } = this.#options;
    switch (name) {
      case 'noodles': {
        this.#levels ??= await backend.suggestLevels();
        return createModelsPage(this.#levels, chosen);
      }
      case 'cake': {
        return createFleetPage(backend.fleet, this.#fleet);
      }
      case 'egg': {
        return this.#place.open();
      }
      case 'toppings': {
        return this.#toppings.open(this.#place.answer);
      }
      case 'fire': {
        return createFirePage(stage.theme, await backend.preview(this.choices));
      }
      default: {
        return createProjectPage(stage.theme, backend.facts);
      }
    }
  }

  /** Takes the row that the developer chose. Gives true when the next step can come. */
  public async choose(name: StepName | undefined, id: string): Promise<boolean> {
    switch (name) {
      case 'noodles': {
        const level = LEVELS.find((one) => one === id);
        if (level !== undefined) {
          await this.#chooseModel(level);
        }
        return level === undefined;
      }
      case 'cake': {
        this.#fleet = id;
        return true;
      }
      case 'egg': {
        return this.#place.choose(id);
      }
      case 'toppings': {
        return this.#toppings.choose(id);
      }
      default: {
        return true;
      }
    }
  }

  /** Gives false when the developer leaves the step. */
  public goBack(name: StepName | undefined): boolean {
    return name === 'toppings' && this.#toppings.goBack();
  }

  async #chooseModel(level: Level): Promise<void> {
    const { backend, dialogs, show } = this.#options;
    const id = await dialogs.chooseModel(this.#levels?.[level] ?? '');
    if (id === undefined) {
      show(await this.open('noodles', level));
      return;
    }
    // The others follow the model that leads.
    this.#levels =
      level === 'hard' || this.#levels === undefined
        ? await backend.suggestLevels(id)
        : { ...this.#levels, [level]: id };
    show(await this.open('noodles', GO));
  }
}
