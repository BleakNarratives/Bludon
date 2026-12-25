import { clean, readCheck } from '@udon/events';
import type { Check, UdonEvent } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { writeCheckNotice } from './check-notice.ts';
import { COPIES } from './clean-check.ts';
import type { CleanCheck, FileVersion } from './clean-check.ts';
import { countSkippedTests } from './skipped-tests.ts';
import { toPlainLine } from './work.ts';

const MS_PER_SECOND = 1000;
const NO_SANDBOX =
  'The check needs a sandbox, and this session works without one. Choose one with /sandbox.';

/** `look` only finds out if the last check is still about the files as they are now. */
export type CheckOrder = 'look' | 'run' | 'stop';

export interface ChecksOptions {
  /** Missing where the session has no sandbox. */
  readonly cleanCheck: CleanCheck | undefined;
  /** Checks after each turn that changed a file. */
  readonly isOn: boolean;
  readonly onEvent: (event: UdonEvent) => void;
  readonly record: Pick<JobRecord, 'findCheck' | 'saveCheck'>;
  readonly row: Pick<SessionRow, 'id'>;
}

interface Running {
  readonly controller: AbortController;
  readonly version: string;
  readonly done: Promise<void>;
}

/** Checks the work of the agent in a clean sandbox, and keeps what came out. */
export class Checks {
  readonly #options: ChecksOptions;
  readonly #closing = new AbortController();
  #last: Check | undefined;
  #running: Running | undefined;
  /** The files at the start of the turn. */
  #before: Promise<FileVersion | undefined> | undefined;
  /** Looks if the work changed a file. */
  #following: Promise<void> = Promise.resolve();

  public constructor(options: ChecksOptions) {
    this.#options = options;
    this.#last = readCheck(options.record.findCheck(options.row.id) ?? 'null');
  }

  public get history(): readonly UdonEvent[] {
    return this.#last === undefined ? [] : [{ check: this.#last, type: 'check' }];
  }

  /** Gives what the agent has to hear with its next message. */
  public startTurn(): string {
    this.#before = this.#readVersion();
    const last = this.#last;
    if (last?.state !== 'failed' || last.agentKnows) {
      return '';
    }
    this.#keep({ ...last, agentKnows: true });
    return writeCheckNotice(last);
  }

  /** The files can be others now. */
  public follow(): void {
    this.#following = this.#followWork();
  }

  /** Waits for the check that runs, or that is about to start. */
  public async wait(): Promise<void> {
    await this.#following;
    await this.#running?.done;
  }

  /** Rejects with the reason when a check cannot start. It does not wait for the end. */
  public async order(order: CheckOrder): Promise<void> {
    if (order === 'stop') {
      this.#running?.controller.abort();
      return;
    }
    const version = await this.#readVersion();
    this.#compare(version);
    if (order === 'run') {
      const { cleanCheck } = this.#options;
      if (cleanCheck === undefined) {
        throw new Error(NO_SANDBOX);
      }
      await this.#start(cleanCheck, version ?? (await cleanCheck.readVersion()));
    }
  }

  /** Stops the check that runs, and waits until its sandbox has gone. */
  public async close(): Promise<void> {
    this.#closing.abort();
    await this.wait();
  }

  async #followWork(): Promise<void> {
    const { cleanCheck } = this.#options;
    const version = await this.#readVersion();
    this.#compare(version);
    const { isOn } = this.#options;
    if (!isOn || version === undefined || cleanCheck === undefined || cleanCheck.isRemote) {
      return;
    }
    const before = await this.#before;
    const known = this.#running?.version ?? this.#last?.version ?? before?.id;
    if (known === version.id) {
      return;
    }
    try {
      await this.#start(cleanCheck, version);
    } catch {
      // The project has no check. The developer hears that when they ask for one.
    }
  }

  /** The last check is about other files after a change. */
  #compare(version: FileVersion | undefined): void {
    const last = this.#last;
    const isOld = last !== undefined && version !== undefined && last.version !== version.id;
    if (last !== undefined && last.isOld !== isOld) {
      const next = { ...last, isOld };
      this.#keep(next);
      this.#options.onEvent({ check: next, type: 'check' });
    }
  }

  async #start(cleanCheck: CleanCheck, { files, id: version }: FileVersion): Promise<void> {
    const command = toPlainLine(await cleanCheck.findCommand());
    if (this.#closing.signal.aborted) {
      return;
    }
    // The files changed, so nobody needs the result of the one before.
    const before = this.#running;
    before?.controller.abort();
    const controller = new AbortController();
    const check: Check = {
      agentKnows: false,
      command,
      endedAt: null,
      exitCode: null,
      files,
      id: Bun.randomUUIDv7(),
      isOld: false,
      output: '',
      place: cleanCheck.place,
      seconds: 0,
      skipped: 0,
      state: 'runs',
      step: '',
      version,
    };
    const done = this.#runAfter(before?.done, check, { cleanCheck, controller });
    this.#running = { controller, done, version };
  }

  async #runAfter(
    before: Promise<void> | undefined,
    check: Check,
    {
      cleanCheck,
      controller,
    }: { readonly cleanCheck: CleanCheck; readonly controller: AbortController },
  ): Promise<void> {
    await before;
    const signal = AbortSignal.any([this.#closing.signal, controller.signal]);
    const start = performance.now();
    const tell = (change: Partial<Check>): Check => {
      const seconds = Math.round((performance.now() - start) / MS_PER_SECOND);
      const next = { ...check, ...change, seconds };
      this.#options.onEvent({ check: next, type: 'check' });
      return next;
    };
    let end: Partial<Check> = { state: 'stopped' };
    try {
      signal.throwIfAborted();
      const { exitCode, output, step } = await cleanCheck.run({
        onStep: (now) => {
          tell({ step: toPlainLine(now) });
        },
        signal,
      });
      const state = exitCode === 0 ? 'passed' : 'failed';
      end = {
        // The agent cannot repair the place.
        agentKnows: step === COPIES,
        exitCode,
        output: clean(output),
        skipped: countSkippedTests(output),
        state,
        step: toPlainLine(step),
      };
    } catch {
      // Only a stop ends here.
    }
    const isLast = this.#running?.controller === controller;
    const ended = tell({ ...end, endedAt: Date.now() });
    if (isLast) {
      this.#running = undefined;
    }
    // The session closes, so the record keeps the last one that ended.
    if (isLast && !this.#closing.signal.aborted) {
      this.#keep(ended);
      // The agent or the developer can have changed a file in the meantime.
      this.#compare(await this.#readVersion());
    }
  }

  async #readVersion(): Promise<FileVersion | undefined> {
    try {
      return await this.#options.cleanCheck?.readVersion();
    } catch {
      // The sync says what is wrong.
      return undefined;
    }
  }

  #keep(check: Check): void {
    const { record, row } = this.#options;
    this.#last = check;
    record.saveCheck(row.id, JSON.stringify(check));
  }
}
