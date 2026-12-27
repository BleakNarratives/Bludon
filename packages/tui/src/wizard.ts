import { decodePasteBytes } from '@opentui/core';
import type { CliRenderer, KeyEvent, PasteEvent } from '@opentui/core';

import { Kitchen } from './kitchen.ts';
import type { Stage } from './stage.ts';
import { WizardAnswers } from './wizard-answers.ts';
import type { WizardBackend } from './wizard-backend.ts';
import { WizardCare } from './wizard-care.ts';
import { readProblem, WizardDialogs } from './wizard-dialogs.ts';
import { BACK, createProblemPage, describeSteps, LATER } from './wizard-pages.ts';
import type { StepName } from './wizard-pages.ts';
import { WizardThemes } from './wizard-themes.ts';
import { WizardView } from './wizard-view.ts';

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
  readonly #answers: WizardAnswers;
  readonly #themes: WizardThemes;
  readonly #care: WizardCare;
  readonly #steps: readonly StepName[];
  readonly #end = Promise.withResolvers<WizardEnd>();
  #step = 0;
  #frames = 0;
  #isDone = false;
  /** The next step is not there yet, so a key would be for the wrong one. */
  #isBusy = true;

  public constructor(stage: Stage, backend: WizardBackend) {
    const { renderer, theme } = stage;
    const context = renderer.root.ctx;
    this.#renderer = renderer;
    this.#stage = stage;
    this.#backend = backend;
    this.#steps = [
      ...(backend.asksAboutProject ? (['broth'] as const) : []),
      'bowl',
      'noodles',
      'cake',
      'egg',
      'toppings',
      'spice',
      'fire',
    ];
    this.#kitchen = new Kitchen(context, theme);
    if (!backend.asksAboutProject) {
      this.#kitchen.put('broth', false);
    }
    this.#view = new WizardView(context, theme, ({ id }) => {
      void this.#do(async () => this.#choose(id));
    });
    this.#dialogs = new WizardDialogs({ backend, context, stage, view: this.#view });
    this.#answers = new WizardAnswers({
      backend,
      dialogs: this.#dialogs,
      show: (page) => {
        this.#view.show(page, this.#describeSteps());
      },
      stage,
    });
    const onBack = (): void => {
      void this.#do(async () => this.#goBack());
    };
    const onDone = (): void => {
      void this.#do(async () => this.#goOn());
    };
    this.#themes = new WizardThemes({ context, onBack, onDone, stage, view: this.#view });
    this.#care = new WizardCare({ context, onBack, onDone, stage, view: this.#view });
    stage.tellTheme((next) => {
      this.#kitchen.repaint(next);
      this.#view.repaint(next, this.#describeSteps());
      this.#themes.repaint(next);
    });
    renderer.root.add(this.#kitchen);
    renderer.root.add(this.#view.root);
  }

  /** What the first session starts with. Nothing when the developer did not finish the steps. */
  public get order(): string | undefined {
    return this.#isDone ? this.#care.order : undefined;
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
    if (id === LATER) {
      this.#end.resolve('later');
    } else if (id === BACK && name !== 'toppings') {
      await this.#goBack();
    } else if (name === 'fire') {
      await this.#backend.save(this.#answers.choices);
      this.#isDone = true;
      this.#end.resolve('done');
    } else if (await this.#answers.choose(name, id)) {
      await this.#goOn();
    }
  }

  async #goOn(): Promise<void> {
    const name = this.#steps[this.#step];
    if (name !== undefined && name !== 'bowl' && name !== 'fire') {
      this.#kitchen.put(name);
    }
    this.#step += 1;
    await this.#showStep();
  }

  async #goBack(): Promise<void> {
    if (this.#answers.goBack(this.#steps[this.#step])) {
      return;
    }
    if (this.#step === 0) {
      this.#end.resolve('later');
      return;
    }
    this.#step -= 1;
    const name = this.#steps[this.#step];
    if (name !== undefined && name !== 'bowl' && name !== 'fire') {
      this.#kitchen.takeOut(name);
    }
    await this.#showStep();
  }

  async #showStep(): Promise<void> {
    const name = this.#steps[this.#step];
    if (name === 'bowl') {
      this.#themes.open(this.#describeSteps());
    } else if (name === 'spice') {
      this.#care.open(this.#describeSteps());
    } else {
      this.#view.show(await this.#answers.open(name), this.#describeSteps());
    }
  }

  #describeSteps(): ReturnType<typeof describeSteps> {
    return describeSteps(this.#stage.theme, this.#steps, this.#step);
  }
}
