import type { FleetRules } from '@udon/config';
import type { Fleet as FleetView, UdonEvent, Usage } from '@udon/events';

import type { WriterWork } from './agent-tools.ts';
import { SectionReader } from './fleet-sections.ts';
import type { Section } from './fleet-sections.ts';
import { FleetTeam } from './fleet-team.ts';
import type { TeamOptions } from './fleet-team.ts';
import { writeNews, writePlanHead, writeSetupHead } from './fleet-text.ts';
import type { Starter } from './fleet-text.ts';
import type { TurnResult } from './run-turn.ts';
import { findSmallModel, writeModelName } from './small-model.ts';
import { findUseful } from './useful-check.ts';
import type { UsefulCheck } from './useful-check.ts';

/** How often the lead can send work back after all parts were ready. */
const MAX_ROUNDS = 5;

export interface FleetOptions extends Pick<TeamOptions['checks'], 'findModel' | 'pi'> {
  /** Reads what the project says about fleets. The developer allows it first. */
  readonly allowFleet: () => Promise<FleetRules>;
  readonly onEvent: (event: UdonEvent) => void;
  /** Takes back the messages that the lead has not read. */
  readonly takeUnread: () => readonly string[];
  /** Gives the lead a message. `said` is the part that the developer wrote. */
  readonly turn: (said: string | undefined, head: string) => Promise<TurnResult>;
  readonly writer: WriterWork;
}

/** One message for the lead. */
interface Step {
  readonly hasReports: boolean;
  readonly head: string;
  readonly said: string | undefined;
}

/**
 * Does one request with many agents at the same moment. The agent of the chat leads: it plans and
 * decides. A cheap model writes each part, and starts as soon as its part of the plan is there.
 */
export class Fleet {
  readonly #options: FleetOptions;
  readonly #reader = new SectionReader();
  /** Messages that came while the lead waited for the others. */
  readonly #held: string[] = [];
  /** What the writers of the fleets before used. */
  #spent: readonly Usage[] = [];
  #team: FleetTeam | undefined;
  #view: FleetView | undefined;
  #isRunning = false;
  #round = 1;
  #isStopped = false;
  #rules: FleetRules['checks'] = [];
  #useful: UsefulCheck | undefined;

  public constructor(options: FleetOptions) {
    this.#options = options;
  }

  /** The developer stopped it, or it failed, and it can still go on. */
  public get isOpen(): boolean {
    return this.#team !== undefined;
  }

  /** What the writers used. The session of the lead does not know it. */
  public get usage(): readonly Usage[] {
    return [...this.#spent, ...(this.#team?.usage ?? [])];
  }

  /** `from` says who wants the fleet. The lead has read the request already when it wants one. */
  public async start(request: string, from: Starter = 'developer'): Promise<TurnResult> {
    await this.close();
    const { allowFleet, findModel, onEvent, pi, writer } = this.#options;
    const small = await findSmallModel(pi);
    if (small === undefined) {
      throw new Error('Choose a model first with /model.');
    }
    const rules = await allowFleet();
    this.#rules = rules.checks;
    this.#team = new FleetTeam({
      ...writer,
      checks: { findModel, pi, rules },
      model: writeModelName(writer.providers, small),
      onChange: () => {
        this.#show({});
      },
      onEvent,
      request,
    });
    this.#view = {
      checks: [],
      endedAt: null,
      findings: [],
      model: small.name,
      parts: [],
      request,
      stage: 'plans',
      startedAt: Date.now(),
    };
    this.#show({});
    return this.#run({
      hasReports: false,
      head: writePlanHead(rules, from),
      said: from === 'developer' ? request : undefined,
    });
  }

  /** The developer goes on after a stop. */
  public async say(message: string): Promise<TurnResult> {
    this.#show({ endedAt: null });
    return this.#run(this.#readNews(message));
  }

  /** Keeps a message for the lead, which waits for the others. Gives false when no fleet works. */
  public hold(message: string): boolean {
    if (this.#isRunning) {
      this.#held.push(message);
      this.#team?.hurry();
    }
    return this.#isRunning;
  }

  /** Tells one agent something, past the lead. Gives false when it is too late for that. */
  public tell(part: string, message: string): boolean {
    const isTold = this.#isRunning && !this.#isStopped && this.#team?.say(part, message) === true;
    if (isTold) {
      // It is new work, so the lead can send it back as often as the first.
      this.#round = 1;
    }
    return isTold;
  }

  public takeHeld(): readonly string[] {
    return this.#held.splice(0);
  }

  /** Gives a check once that the lead chose itself, and that helped. */
  public takeUseful(): UsefulCheck | undefined {
    const useful = this.#useful;
    this.#useful = undefined;
    return useful;
  }

  /** Stops one agent, or all work. */
  public async stop(part?: string): Promise<void> {
    if (part === undefined) {
      this.#isStopped = this.#isRunning;
      this.#team?.hurry();
    }
    await this.#team?.stop(part);
  }

  /** The agent of the chat talks with the developer about the rules. `file` is the config file. */
  public async setUp(file: string): Promise<TurnResult> {
    await this.close();
    return this.#options.turn('setup', writeSetupHead(file));
  }

  public async close(): Promise<void> {
    const team = this.#team;
    if (team !== undefined) {
      await team.close();
      this.#spent = this.usage;
      this.#team = undefined;
    }
  }

  async #run(first: Step): Promise<TurnResult> {
    this.#isRunning = true;
    this.#isStopped = false;
    const { pi } = this.#options;
    // All wait for the lead, and another call with fresh eyes reads the whole work at the end.
    const { thinkingLevel } = pi;
    pi.setThinkingLevel('low');
    const stopListening = pi.subscribe((event) => {
      if (event.type === 'message_update') {
        const update = event.assistantMessageEvent;
        if (update.type === 'text_delta') {
          this.#take(this.#reader.add(update.delta));
        } else if (update.type === 'text_end') {
          this.#take(this.#reader.end());
        }
      } else if (event.type === 'message_start') {
        this.#reader.reset();
      }
    });
    try {
      const result = await this.#lead(first);
      // After a stop or a failure, the writers wait for the next message with all that they know.
      await (result.outcome === 'done' ? this.close() : this.#team?.stop());
      if (result.outcome === 'done' && this.#view !== undefined) {
        this.#useful = findUseful(this.#view, this.#rules);
      }
      return result;
    } finally {
      stopListening();
      pi.setThinkingLevel(thinkingLevel);
      this.#isRunning = false;
      this.#show({ endedAt: Date.now() });
    }
  }

  /** Brings the lead what the others need, until all parts are ready and good. */
  async #lead(first: Step): Promise<TurnResult> {
    let step = first;
    this.#round = 1;
    for (;;) {
      const before = this.#team?.orders;
      const result = await this.#options.turn(step.said, step.head);
      if (this.#isStopped) {
        return { outcome: 'aborted' };
      }
      const isQuiet = this.#endTurn(result, before);
      const isLast = step.hasReports && this.#round > MAX_ROUNDS;
      if (result.outcome !== 'done' || this.#team?.isEmpty !== false || isLast) {
        return result;
      }
      if (step.hasReports && isQuiet && (await this.#isGood(this.#team))) {
        return result;
      }
      this.#round += step.hasReports ? 1 : 0;
      this.#show({ stage: 'waits' });
      if (this.#held.length === 0) {
        await this.#team.waitForNews();
      }
      if (this.#hasStopped()) {
        return { outcome: 'aborted' };
      }
      step = this.#readNews(this.#takeMessages());
    }
  }

  /** Nothing is left for the lead. The one that reads all parts can still find something. */
  async #isGood(team: FleetTeam): Promise<boolean> {
    const { orders } = team;
    if (team.checks.whole.isReading) {
      this.#show({ stage: 'waits' });
      await team.waitForNews();
    }
    // After a repair, the lead has to try the work again.
    return this.#held.length === 0 && team.orders === orders && !team.checks.dropLate();
  }

  /** Gives true when the lead gave no work. */
  #endTurn({ outcome }: TurnResult, before: number | undefined): boolean {
    if (outcome === 'done') {
      this.#team?.endTurn();
      this.#show({});
    }
    return this.#team?.orders === before;
  }

  #hasStopped(): boolean {
    return this.#isStopped;
  }

  /** What the lead has to know now. */
  #readNews(said: string | undefined): Step {
    const news = this.#team?.takeNews() ?? { questions: [] };
    const hasReports = news.reports !== undefined;
    this.#show({ stage: hasReports ? 'joins' : 'waits' });
    const head = writeNews({
      ...news,
      hasMessage: said !== undefined,
      isLast: this.#round > MAX_ROUNDS,
    });
    return { hasReports, head, said };
  }

  /** What the developer said while nobody could read it. */
  #takeMessages(): string | undefined {
    const messages = [...this.takeHeld(), ...this.#options.takeUnread()];
    for (const message of messages) {
      this.#options.onEvent({ message, type: 'message_read' });
    }
    return messages.length === 0 ? undefined : messages.join('\n\n');
  }

  #take(sections: readonly Section[]): void {
    for (const section of sections) {
      this.#team?.take(section);
    }
  }

  #show(news: Partial<FleetView>): void {
    if (this.#view !== undefined) {
      const { checks, findings } = this.#team?.checks ?? this.#view;
      const parts = this.#team?.parts ?? this.#view.parts;
      this.#view = {
        ...this.#view,
        ...news,
        checks: [...checks],
        findings: [...findings],
        parts: [...parts],
      };
      this.#options.onEvent({ fleet: this.#view, type: 'fleet' });
    }
  }
}
