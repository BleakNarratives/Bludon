import { decodePasteBytes } from '@opentui/core';
import type { CliRenderer, KeyEvent, PasteEvent } from '@opentui/core';

import type { KnownPlace } from './backend.ts';
import { Kitchen } from './kitchen.ts';
import type { Stage } from './stage.ts';
import type { Span } from './text.ts';
import type { Levels, WizardBackend, WizardChoices } from './wizard-backend.ts';
import { readProblem, WizardDialogs } from './wizard-dialogs.ts';
import {
  BACK,
  createFirePage,
  createModelsPage,
  createPlacePage,
  createProblemPage,
  createProjectPage,
  describeSteps,
  GO,
  LATER,
  LEVELS,
  writeProblem,
} from './wizard-pages.ts';
import type { Level, StepName } from './wizard-pages.ts';
import { WizardToppings } from './wizard-toppings.ts';
import { WizardView } from './wizard-view.ts';
import type { Page } from './wizard-view.ts';

/** About 30 pictures in a second. */
const FRAME_MS = 33;
/** The light changes as slowly as in a session. */
const LIGHT_FRAMES = 4;

type WizardEnd = 'done' | 'later' | 'left';

/** The first start in a project: each step puts something into the bowl, and then it cooks. */
export class Wizard {
  readonly #renderer: CliRenderer;
  readonly #stage: Stage;
  readonly #backend: WizardBackend;
  readonly #kitchen: Kitchen;
  readonly #view: WizardView;
  readonly #dialogs: WizardDialogs;
  readonly #toppings: WizardToppings;
  readonly #steps: readonly StepName[];
  readonly #end = Promise.withResolvers<WizardEnd>();
  #step = 0;
  #frames = 0;
  #levels: Levels | undefined;
  #place: string | null;
  #places: readonly KnownPlace[] = [];
  /** The next step is not there yet, so a key would be for the wrong one. */
  #isBusy = true;

  public constructor(stage: Stage, backend: WizardBackend) {
    const { renderer, theme } = stage;
    const context = renderer.root.ctx;
    this.#renderer = renderer;
    this.#stage = stage;
    this.#backend = backend;
    this.#place = backend.place;
    this.#steps = [
      ...(backend.asksAboutProject ? (['broth'] as const) : []),
      'noodles',
      'egg',
      'toppings',
      'fire',
    ];
    this.#kitchen = new Kitchen(context, theme);
    if (!backend.asksAboutProject) {
      this.#kitchen.put('broth', false);
    }
    this.#view = new WizardView(context, theme, ({ id }) => {
      void this.#do(async () => this.#choose(id));
    });
    this.#dialogs = new WizardDialogs({ backend, context, theme, view: this.#view });
    this.#toppings = new WizardToppings({
      backend,
      dialogs: this.#dialogs,
      show: (page) => {
        this.#view.show(page, this.#describeSteps());
      },
      theme,
    });
    renderer.root.add(this.#kitchen);
    renderer.root.add(this.#view.root);
  }

  get #choices(): WizardChoices {
    return { levels: this.#levels, place: this.#place, toppings: this.#toppings.answers };
  }

  /** `load` gets the screen of the session ready while the bowl cooks. Gives nothing when the developer left. */
  public async run<T>(load: () => Promise<T>): Promise<T | undefined> {
    const timer = setInterval(() => {
      this.#tick();
    }, FRAME_MS);
    this.#listen('on');
    try {
      await this.#do(async () => this.#showStep());
      const end = await this.#end.promise;
      if (end === 'left') {
        return undefined;
      }
      this.#view.root.visible = false;
      const cooking = end === 'done' ? this.#kitchen.cook() : undefined;
      const [loaded] = await Promise.all([load(), cooking]);
      return loaded;
    } finally {
      clearInterval(timer);
      this.#listen('off');
      this.#view.clear();
      this.#view.root.destroyRecursively();
      this.#kitchen.destroy();
    }
  }

  #listen(way: 'off' | 'on'): void {
    const { keyInput } = this.#renderer;
    keyInput[way]('keypress', this.#press);
    keyInput[way]('paste', this.#paste);
    this.#renderer[way]('resize', this.#fit);
    this.#renderer[way]('destroy', this.#leave);
  }

  readonly #fit = (): void => {
    this.#view.fit();
  };

  readonly #leave = (): void => {
    this.#end.resolve('left');
    this.#kitchen.skip();
  };

  readonly #paste = (event: PasteEvent): void => {
    if (this.#dialogs.paste(decodePasteBytes(event.bytes))) {
      event.preventDefault();
    }
  };

  readonly #press = (key: KeyEvent): void => {
    if (key.ctrl && key.name === 'c') {
      this.#leave();
    } else if (this.#kitchen.isCooking) {
      this.#kitchen.skip();
    } else if (!this.#isBusy || this.#view.hasInsert) {
      if (this.#view.press(key)) {
        key.preventDefault();
      } else if (key.name === 'escape') {
        void this.#do(async () => this.#goBack());
      }
      return;
    }
    key.preventDefault();
  };

  #tick(): void {
    this.#frames += 1;
    if (this.#frames % LIGHT_FRAMES === 0) {
      this.#stage.tick(this.#kitchen.isCooking ? 'works' : 'calm');
    }
    this.#kitchen.tick();
  }

  /** One thing at a time. A problem shows in the step where it happened. */
  async #do(work: () => Promise<void>): Promise<void> {
    this.#isBusy = true;
    try {
      await work();
    } catch (error) {
      const page = createProblemPage(readProblem(error), this.#stage.theme);
      this.#view.show(page, this.#describeSteps());
    } finally {
      this.#isBusy = false;
    }
  }

  async #choose(id: string): Promise<void> {
    const name = this.#steps[this.#step];
    const level = LEVELS.find((one) => one === id);
    if (name === 'toppings') {
      if (await this.#toppings.choose(id)) {
        await this.#goOn();
      }
    } else if (id === LATER) {
      this.#end.resolve('later');
    } else if (id === BACK) {
      await this.#goBack();
    } else if (level !== undefined) {
      await this.#chooseModel(level);
    } else if (name === 'egg') {
      await this.#choosePlace(id);
    } else if (name === 'fire') {
      await this.#backend.save(this.#choices);
      this.#end.resolve('done');
    } else {
      await this.#goOn();
    }
  }

  async #goOn(): Promise<void> {
    const name = this.#steps[this.#step];
    if (name !== undefined && name !== 'fire') {
      this.#kitchen.put(name);
    }
    this.#step += 1;
    await this.#showStep();
  }

  async #goBack(): Promise<void> {
    if (this.#steps[this.#step] === 'toppings' && this.#toppings.goBack()) {
      return;
    }
    if (this.#step === 0) {
      this.#end.resolve('later');
      return;
    }
    this.#step -= 1;
    const name = this.#steps[this.#step];
    if (name !== undefined && name !== 'fire') {
      this.#kitchen.takeOut(name);
    }
    await this.#showStep();
  }

  async #showStep(chosen?: string, news: readonly Span[] = []): Promise<void> {
    this.#view.show(await this.#createPage(chosen, news), this.#describeSteps());
  }

  #describeSteps(): readonly Span[] {
    return describeSteps(this.#stage.theme, this.#steps, this.#step);
  }

  async #createPage(chosen: string | undefined, news: readonly Span[]): Promise<Page> {
    const { theme } = this.#stage;
    const name = this.#steps[this.#step];
    switch (name) {
      case 'noodles': {
        this.#levels ??= await this.#backend.suggestLevels();
        return createModelsPage(this.#levels, { chosen, isFirst: this.#step === 0 });
      }
      case 'egg': {
        this.#places = await this.#backend.listPlaces(this.#place ?? '');
        return createPlacePage(this.#places, chosen ?? this.#place, news);
      }
      case 'toppings': {
        return this.#toppings.open(this.#place);
      }
      case 'fire': {
        return createFirePage(theme, await this.#backend.preview(this.#choices));
      }
      default: {
        return createProjectPage(theme, this.#backend.facts);
      }
    }
  }

  async #chooseModel(level: Level): Promise<void> {
    const id = await this.#dialogs.chooseModel(this.#levels?.[level] ?? '');
    if (id === undefined) {
      await this.#showStep(level);
      return;
    }
    // The others follow the model that leads.
    this.#levels =
      level === 'hard' || this.#levels === undefined
        ? await this.#backend.suggestLevels(id)
        : { ...this.#levels, [level]: id };
    await this.#showStep(GO);
  }

  async #choosePlace(id: string): Promise<void> {
    const place = this.#places.find((one) => one.id === id);
    if (place?.state === 'missing' || place?.state === 'off') {
      const text = place.help ?? `${place.name} is not ready.`;
      await this.#showStep(id, writeProblem(this.#stage.theme, text));
    } else if (place?.state === 'unconnected' && !(await this.#dialogs.connectPlace(place))) {
      await this.#showStep(id);
    } else {
      this.#place = place?.id ?? null;
      await this.#goOn();
    }
  }
}
