import { clean, findPaused } from '@udon/events';
import type { Flow, UdonEvent } from '@udon/events';

import type { Item } from './items.ts';

/** Shows where a flow stands: when it needs the developer, and when it has ended. */
export class FlowItems {
  readonly #items: Item[];
  #flow: Flow | undefined;
  /** The jobs did something since the last card. */
  #isOn = false;

  public constructor(items: Item[]) {
    this.#items = items;
  }

  /** The flow stands still, until the developer lets it go on. */
  public get isPaused(): boolean {
    return this.#flow !== undefined && findPaused(this.#flow) !== undefined;
  }

  /** `last` is the place of the last thing before the messages that wait. */
  public follow(event: UdonEvent, last: number): void {
    if (event.type === 'job_started') {
      const { at, count, job, round } = event;
      this.#items.splice(last + 1, 0, { at, count, kind: 'job', name: clean(job), round });
    }
    if (event.type === 'flow') {
      this.#read(cleanFlow(event.flow), last);
    }
  }

  /** Shows where the flow stands, after the agents did something. */
  public show(last: number): void {
    if (this.#flow === undefined || !this.#isOn) {
      return;
    }
    this.#isOn = !this.#flow.isEnded;
    if (this.isPaused || this.#flow.isEnded) {
      this.dropOffer();
      this.#items.splice(last + 1, 0, { flow: this.#flow, isCurrent: true, kind: 'flow' });
    }
  }

  /** An earlier card stays as it was, but it asks for nothing any more. */
  public dropOffer(): void {
    const index = this.#items.findLastIndex((item) => item.kind === 'flow' && item.isCurrent);
    const item = this.#items[index];
    if (item?.kind === 'flow') {
      this.#items[index] = { ...item, isCurrent: false };
    }
  }

  #read(flow: Flow, last: number): void {
    this.#flow = flow;
    const isBroken = flow.isEnded && flow.jobs.some(({ state }) => state !== 'done');
    if (isBroken && this.#isOn) {
      const text = 'The flow ended. The files stay as they are.';
      this.#items.splice(last + 1, 0, { isProblem: false, kind: 'note', text });
    }
    this.#isOn = !flow.isEnded || (this.#isOn && !isBroken);
    if (!this.isPaused) {
      this.dropOffer();
    }
  }
}

function cleanFlow({ isEnded, jobs, request }: Flow): Flow {
  return {
    isEnded,
    jobs: jobs.map(({ name, problems, report, state }) => ({
      name: clean(name),
      problems: problems.map((one) => clean(one)),
      report: clean(report),
      state,
    })),
    request: clean(request),
  };
}
