import type { AgentSession } from '@earendil-works/pi-coding-agent';

import { connectWays, leaveOutMissing } from './connect-ways.ts';
import type { LoadedPlugins } from './connect-ways.ts';
import { openWays } from './open-ways.ts';
import type { WaysOptions } from './open-ways.ts';
import type { Ways } from './ways.ts';

/** The ways to the model of the session, and to those that its jobs use. */
export class Route {
  readonly #main: Ways;
  readonly #others: ReadonlyMap<string, Ways>;
  /** The models that do not answer, with the reason. */
  readonly #problems: Map<string, unknown>;
  readonly #notices = new Map<Ways, string>();
  #ways: Ways;

  public constructor(
    main: Ways,
    others: ReadonlyMap<string, Ways>,
    problems: Map<string, unknown>,
  ) {
    this.#main = main;
    this.#others = others;
    this.#problems = problems;
    this.#ways = main;
  }

  /** The ways that answer now. */
  public get ways(): Ways {
    return this.#ways;
  }

  /** The largest number of ways to one model. */
  public get longest(): number {
    return Math.max(...this.all.map(({ all }) => all.length));
  }

  public get all(): readonly Ways[] {
    return [this.#main, ...this.#others.values()];
  }

  /** What the developer should know about the ways of now. */
  public get notice(): string {
    return this.#notices.get(this.#ways) ?? '';
  }

  /**
   * Starts with the model of the session, and gives what the developer must know about it. A model
   * of a job that does not answer is no problem before somebody starts the job.
   */
  public async connect(
    session: AgentSession,
    problems: LoadedPlugins['problems'],
  ): Promise<string> {
    for (const [model, ways] of this.#others) {
      try {
        this.#notices.set(ways, leaveOutMissing(session, ways, problems));
      } catch (error) {
        this.#problems.set(model, error);
      }
    }
    return connectWays(session, this.#main, problems);
  }

  /** Throws when a job could not start. */
  public check(
    jobs: readonly { readonly name: string; readonly model: string | undefined }[],
  ): void {
    for (const { model, name } of jobs) {
      if (model !== undefined && (this.#problems.has(model) || !this.#others.has(model))) {
        const error = this.#problems.get(model);
        const reason =
          error instanceof Error
            ? error.message
            : 'Udon read the models of the jobs when it opened this session. Open the session again.';
        throw new Error(`The job "${name}" cannot use the model "${model}". ${reason}`);
      }
    }
  }

  /** The next answer comes from this model, or else from the one of the session. */
  public take(model: string | null): void {
    this.#ways = this.#others.get(model ?? '') ?? this.#main;
  }
}

/** Finds the ways to the model of the session, and to those that it needs later. */
export async function openRoute(options: WaysOptions, later: readonly string[]): Promise<Route> {
  const main = await openWays(options);
  const others = new Map<string, Ways>();
  const problems = new Map<string, unknown>();
  for (const model of later) {
    try {
      others.set(model, await openWays({ ...options, model }));
    } catch (error) {
      problems.set(model, error);
    }
  }
  return new Route(main, others, problems);
}
