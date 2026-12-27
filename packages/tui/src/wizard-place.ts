import type { KnownPlace } from './backend.ts';
import type { Stage } from './stage.ts';
import type { WizardBackend } from './wizard-backend.ts';
import type { WizardDialogs } from './wizard-dialogs.ts';
import { createPlacePage, writeProblem } from './wizard-pages.ts';
import type { Page } from './wizard-view.ts';

export interface WizardPlaceOptions {
  readonly backend: Pick<WizardBackend, 'listPlaces' | 'place'>;
  readonly dialogs: Pick<WizardDialogs, 'connectPlace'>;
  readonly show: (page: Page) => void;
  readonly stage: Pick<Stage, 'theme'>;
}

/** The step that asks where the work happens. */
export class WizardPlace {
  readonly #options: WizardPlaceOptions;
  #answer: string | null;
  #places: readonly KnownPlace[] = [];

  public constructor(options: WizardPlaceOptions) {
    this.#options = options;
    this.#answer = options.backend.place;
  }

  /** Null when Udon decides. */
  public get answer(): string | null {
    return this.#answer;
  }

  public async open(chosen = this.#answer, problem?: string): Promise<Page> {
    const { backend, stage } = this.#options;
    this.#places = await backend.listPlaces(this.#answer ?? '');
    const news = problem === undefined ? [] : writeProblem(stage.theme, problem);
    return createPlacePage(this.#places, chosen, news);
  }

  /** Gives true when the place is ready, so the next step can come. */
  public async choose(id: string): Promise<boolean> {
    const { dialogs, show } = this.#options;
    const place = this.#places.find((one) => one.id === id);
    if (place?.state === 'missing' || place?.state === 'off') {
      show(await this.open(id, place.help ?? `${place.name} is not ready.`));
      return false;
    }
    if (place?.state === 'unconnected' && !(await dialogs.connectPlace(place))) {
      show(await this.open(id));
      return false;
    }
    this.#answer = place?.id ?? null;
    return true;
  }
}
