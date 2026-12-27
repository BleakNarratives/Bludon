import {
  addToFleet,
  AUTO,
  parseProjectJobs,
  planOwnCares,
  readConfig,
  readModelNames,
  readProjectJobs,
} from '@udon/config';
import type { FleetRules, ProjectJobs, Service, WatchJob, WorkJob } from '@udon/config';
import { compareTexts, findProject } from '@udon/workspace';
import type { Trust } from '@udon/workspace';

import { Crew } from './crew.ts';
import type { CrewOptions } from './crew.ts';
import type { FleetChecksOptions } from './fleet-checks.ts';
import { readRule } from './open-ways.ts';
import type { ProjectFile } from './project-file.ts';
import type { RecipeDialog, RecipeQuestion } from './recipe-gate.ts';
import type { UsefulCheck } from './useful-check.ts';
import { findWatchModel } from './watch-model.ts';
import type { WatchModels } from './watch-model.ts';

const NOT_WATCHED =
  'Nobody watches this session, because you did not allow the jobs in .udon/config.yaml.';
const GONE = 'Nobody watches this session, because .udon/config.yaml has no watching job any more.';
const NOT_ALLOWED =
  'The flow did not start, because you did not allow the jobs in .udon/config.yaml.';
const NO_RULES =
  'The lead decides alone how to split and what to check, because you did not allow the rules in .udon/config.yaml.';
const NO_JOBS = `This project has no jobs. Write them in .udon/config.yaml, for example:
jobs:
  plan:
    do: Write a plan. Change no file.
    approval: true
  build:
    needs: plan`;

export type { Crew } from './crew.ts';
export { ProjectFile } from './project-file.ts';

export interface JobsOptions extends Omit<CrewOptions, 'mayUse'> {
  /** Without it, the answer is no. */
  readonly dialog: RecipeDialog | undefined;
  readonly file: ProjectFile;
  readonly home: string;
  readonly record: Trust;
  /** The folder where the developer started the session. The agent can work in a copy. */
  readonly repo: string;
}

/**
 * The agents that the project describes. They cost model calls and read all of the work, so the
 * developer allows each text of them once.
 */
export class ProjectWork {
  public readonly crew: Crew;
  public readonly file: ProjectFile;
  readonly #options: JobsOptions;
  readonly #mayUse: WatchModels['mayUse'];
  readonly #project: string;
  /** The text whose agents watch now. */
  #started = '';

  private constructor(options: CrewOptions & JobsOptions, project: string) {
    this.crew = new Crew(options);
    this.file = options.file;
    this.#mayUse = options.mayUse;
    this.#options = options;
    this.#project = project;
  }

  /**
   * Starts the agents that watch. The session waits for the answer of the developer, because else
   * the agent would start its first job without them.
   */
  public static async open(options: JobsOptions): Promise<ProjectWork> {
    const { home, providers, repo } = options;
    const mayUse = await readRule({ home, project: repo, providers });
    const work = new ProjectWork({ ...options, mayUse }, await findProject(repo));
    await work.#watch();
    options.file.tellCares(async () => work.#watch());
    return work;
  }

  /** The jobs that do a request. Rejects when there are none, or when the developer says no. */
  public readonly allowJobs = async (): Promise<readonly WorkJob[]> => {
    const jobs = await readProjectJobs(this.#project);
    if (jobs === undefined || jobs.workers.length === 0) {
      throw new Error(NO_JOBS);
    }
    if (!(await this.#allow(jobs, 'flow'))) {
      throw new Error(NOT_ALLOWED);
    }
    if (this.#started !== jobs.text) {
      await this.#start(jobs);
    }
    return jobs.workers;
  };

  /** The services of the team. One can run a program on this computer, so the developer says yes first. */
  public readonly allowServices = async (): Promise<readonly Service[]> => {
    try {
      const jobs = await readProjectJobs(this.#project);
      if (jobs === undefined || jobs.services.length === 0) {
        return [];
      }
      // With agents that watch, the developer has just answered for the whole file.
      const isAllowed =
        jobs.watchers.length > 0
          ? this.#options.record.trustedJobs(this.#project) === jobs.text
          : await this.#allow(jobs, 'services');
      return isAllowed ? jobs.services : [];
    } catch {
      // The start of the watchers has named the mistake already.
      return [];
    }
  };

  /** How a fleet splits and checks its work. Without a yes of the developer, the lead decides. */
  public readonly allowFleet = async (): Promise<FleetRules> => {
    const rules = await this.#allowRules();
    const names = await readModelNames(this.#options.home, this.#project);
    const reviews = rules.reviews.map((review) => ({
      ...review,
      models: review.models.flatMap((model) => names[model] ?? [model]),
    }));
    const all = { ...rules, reviews };
    return addToFleet(all, { checks: await this.#readOwn() }) ?? all;
  };

  /** The fleet is ready, and one of its checks helped. */
  public readonly offerCheck = async (check: UsefulCheck, signal: AbortSignal): Promise<void> => {
    try {
      await this.file.offerCheck(check, signal);
    } catch (error) {
      this.#warn(error instanceof Error ? error.message : String(error));
    }
  };

  public readonly findModel: FleetChecksOptions['findModel'] = async (models) => {
    const { pi, providers } = this.#options;
    return findWatchModel({ models }, { mayUse: this.#mayUse, pi, providers });
  };

  /** What the project says about fleets, after a yes of the developer. */
  async #allowRules(): Promise<FleetRules> {
    const jobs = await readProjectJobs(this.#project);
    if (jobs?.fleet === undefined) {
      return AUTO;
    }
    if (!(await this.#allow(jobs, 'fleet'))) {
      this.#warn(NO_RULES);
      return AUTO;
    }
    if (this.#started !== jobs.text) {
      await this.#start(jobs);
    }
    return jobs.fleet;
  }

  /** What the developer cares about in every project. It is their own file, so nobody has to ask. */
  async #readOwn(): Promise<readonly WatchJob[]> {
    try {
      return planOwnCares(await readConfig(this.#options.home));
    } catch (error) {
      // The agents of the project still watch.
      this.#warn(error instanceof Error ? error.message : String(error));
      return [];
    }
  }

  /** Starts the agents that watch. A mistake in a file does not stop the session. */
  async #watch(): Promise<void> {
    try {
      await this.#startWatchers();
    } catch (error) {
      this.#warn(error instanceof Error ? error.message : String(error));
    }
  }

  async #startWatchers(): Promise<void> {
    const { record } = this.#options;
    const jobs = await readProjectJobs(this.#project);
    if (jobs === undefined || jobs.watchers.length === 0) {
      if (hadWatchers(record.trustedJobs(this.#project))) {
        this.#warn(GONE);
        record.trustJobs(this.#project, '');
      }
      await this.#startOwn();
      return;
    }
    if (await this.#allow(jobs, 'jobs')) {
      await this.#start(jobs);
      return;
    }
    await this.#startOwn();
    if (!this.crew.signal.aborted) {
      this.#warn(NOT_WATCHED);
    }
  }

  async #start({ text, watchers }: ProjectJobs): Promise<void> {
    this.#started = text;
    await this.crew.start([...(await this.#readOwn()), ...watchers]);
  }

  /** Nobody watches for the project. */
  async #startOwn(): Promise<void> {
    this.#started = '';
    await this.crew.start(await this.#readOwn());
  }

  /** The yes is for the whole text, so the question names all that the text can start. */
  async #allow(
    { fleet, services, text, watchers, workers }: ProjectJobs,
    kind: RecipeQuestion['kind'],
  ): Promise<boolean> {
    const { dialog, record } = this.#options;
    const before = record.trustedJobs(this.#project);
    if (before === text) {
      return true;
    }
    const question = {
      ...(hasText(before) && { changes: compareTexts(before, text) }),
      holds: [
        ...(workers.length > 0 ? (['flow'] as const) : []),
        ...(watchers.length > 0 ? (['jobs'] as const) : []),
        ...(fleet === undefined ? [] : (['fleet'] as const)),
        ...(services.length > 0 ? (['services'] as const) : []),
      ],
      isFirst: !hasText(before),
      kind,
      recipe: text,
      secrets: [],
    } as const;
    const { signal } = this.crew;
    const isAllowed = (await dialog?.allow(question, signal).catch(() => false)) ?? false;
    if (!isAllowed || signal.aborted) {
      return false;
    }
    record.trustJobs(this.#project, text);
    return true;
  }

  #warn(problem: string): void {
    this.#options.onEvent({ names: [], problem, type: 'watchers' });
  }
}

/** The models that the jobs of a project name. A file with a mistake gets its message elsewhere. */
export async function listJobModels(repo: string): Promise<readonly string[]> {
  try {
    const jobs = await readProjectJobs(await findProject(repo));
    return [
      ...new Set((jobs?.workers ?? []).flatMap(({ model = '' }) => (model === '' ? [] : [model]))),
    ];
  } catch {
    return [];
  }
}

function hadWatchers(trusted: string | null): boolean {
  try {
    return hasText(trusted) && parseProjectJobs(trusted).watchers.length > 0;
  } catch {
    return true;
  }
}

/** The text is empty after the jobs of a project went away. */
function hasText(trusted: string | null): trusted is string {
  return trusted !== null && trusted !== '';
}
