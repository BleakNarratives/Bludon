import { z } from 'zod';

import type { modelNames } from './model-names.ts';
import { READY_NAMES, writeReadyTask } from './ready-jobs.ts';

export const JOBS_FILE = '.udon/config.yaml';

const DEFAULT_TASK = 'Do what the developer asks for.';

const action = z.enum(['note', 'stop']);
const topic = z.enum(['message', 'thinking', 'tool-call']);
const name = z
  .string()
  .regex(/^[\w-]+$/u, 'The name of a job has only letters, digits, "-" and "_".');
const names = z.union([name.transform((one) => [one]), z.array(name).nonempty()]);

export const job = z.strictObject({
  /** The flow stops after this job, until the developer says yes. */
  approval: z.boolean().optional(),
  /** A note reaches the other agent after its step. A stop breaks off the step that runs now. */
  can: z.array(action).nonempty().optional(),
  /** What the agent of this job does with the request of the developer. */
  do: z.string().trim().nonempty().optional(),
  /** What it watches for, in the words of the developer. */
  'look-for': z.string().trim().nonempty().optional(),
  /** `<provider>/<model>`, or a name. */
  model: z.string().optional(),
  /** The jobs that end before this one starts. Its agent gets their reports. */
  needs: names.optional(),
  /** What makes it look. It always reads all of the stream. */
  on: z.array(topic).nonempty().optional(),
  /** It checks the work of this job. When it finds problems, that job does its work again. */
  'sends-back': name.optional(),
  /** Ready instructions of Udon for a check. `do` can add to them. */
  use: z.enum(READY_NAMES).optional(),
  /** The jobs that it follows. A job without it does work itself. */
  watch: names.optional(),
});
export const jobName = name;

export type Topic = z.infer<typeof topic>;
type Rules = z.infer<typeof job>;
type Names = z.infer<typeof modelNames>;

/** An agent that follows the work of another one while it happens. */
export interface WatchJob {
  readonly name: string;
  readonly canStop: boolean;
  readonly lookFor: string;
  /** The first one that is connected does the job. Empty for a small model of the session. */
  readonly models: readonly string[];
  readonly on: readonly Topic[];
  /** The jobs that it follows in a flow. Without them, it follows each one. */
  readonly watches?: readonly string[];
}

/** An agent that does a part of the work in a flow. */
export interface WorkJob {
  readonly name: string;
  /** It checks the work with ready instructions of Udon. */
  readonly isReadyCheck: boolean;
  /** Missing when it uses the model of the session. */
  readonly model: string | undefined;
  readonly needsApproval: boolean;
  /** The job that does its work again when this one finds problems. */
  readonly sendsBack: string | undefined;
  /** All jobs that must end before, also those that its own needs have. */
  readonly needs: readonly string[];
  readonly task: string;
}

export interface Jobs {
  readonly watchers: readonly WatchJob[];
  /** In the order in which they run. */
  readonly workers: readonly WorkJob[];
}

const OF_WATCHERS = ['can', 'look-for', 'on'] as const;
const OF_WORKERS = ['approval', 'do', 'needs', 'sends-back', 'use'] as const;

export function readJobs(all: Readonly<Record<string, Rules | null>>, models: Names): Jobs {
  const jobs = Object.entries(all).map(([key, rules]) => ({ name: key, rules: rules ?? {} }));
  for (const { name: own, rules } of jobs) {
    const isWatcher = rules.watch !== undefined;
    const wrong = (isWatcher ? OF_WORKERS : OF_WATCHERS).find((key) => rules[key] !== undefined);
    if (wrong !== undefined) {
      throw new Error(
        `${JOBS_FILE}: "${own}" has "${wrong}", but only a job ${isWatcher ? 'without' : 'with'} "watch" can have it.`,
      );
    }
  }
  const workers = placeChecks(jobs.filter(({ rules }) => rules.watch === undefined));
  if (jobs.length > 0 && workers.length === 0) {
    throw new Error(`${JOBS_FILE} needs a job without "watch". It does the work.`);
  }
  const known = workers.map((one) => one.name);
  return {
    watchers: jobs.flatMap(({ name: own, rules }) =>
      rules.watch === undefined
        ? []
        : [readWatcher(own, { ...rules, watch: rules.watch }, { known, models })],
    ),
    workers: sortWorkers(workers),
  };
}

function readWatcher(
  own: string,
  {
    can = ['note', 'stop'],
    'look-for': lookFor,
    model,
    on,
    watch,
  }: Rules & {
    readonly watch: readonly string[];
  },
  { known, models }: { readonly known: readonly string[]; readonly models: Names },
): WatchJob {
  const unknown = watch.find((one) => !known.includes(one));
  if (unknown !== undefined) {
    throw new Error(
      `${JOBS_FILE}: "${own}" watches "${unknown}", but it can only watch "${known.join('", "')}".`,
    );
  }
  if (lookFor === undefined) {
    throw new Error(
      `${JOBS_FILE}: "${own}" needs "look-for", so that it knows what matters to you.`,
    );
  }
  return {
    canStop: can.includes('stop'),
    lookFor,
    models: findModels(models, model),
    name: own,
    on: on ?? ['message', 'thinking', 'tool-call'],
    watches: watch,
  };
}

interface Worker {
  readonly name: string;
  readonly rules: Rules;
}

/**
 * A check with ready instructions needs no word about its place: it comes after the jobs that do
 * the work, and sends it back to the last one that runs.
 */
function placeChecks(workers: readonly Worker[]): readonly Worker[] {
  const work = workers.filter(({ rules }) => rules.use === undefined);
  const builders = work.map(({ name: own }) => own);
  const last = builders.findLast(
    (own) => !work.some(({ rules }) => rules.needs?.includes(own) === true),
  );
  return workers.map(({ name: own, rules }) => {
    if (rules.use === undefined) {
      return { name: own, rules };
    }
    const target = rules['sends-back'];
    const needs = rules.needs ?? (target === undefined ? builders : [target]);
    return {
      name: own,
      rules: {
        ...rules,
        needs,
        'sends-back': target ?? (rules.needs === undefined ? last : needs.at(-1)),
      },
    };
  });
}

/** A job comes after its needs, and else the order of the file counts. */
function sortWorkers(workers: readonly Worker[]): readonly WorkJob[] {
  const sorted: WorkJob[] = [];
  let left = workers;
  while (left.length > 0) {
    const next = left.find(({ rules }) =>
      (rules.needs ?? []).every((need) => sorted.some((one) => one.name === need)),
    );
    if (next === undefined) {
      throw new Error(describeStuck(workers, left));
    }
    sorted.push(readWorker(next, sorted));
    left = left.filter((one) => one !== next);
  }
  return sorted;
}

function readWorker({ name: own, rules }: Worker, before: readonly WorkJob[]): WorkJob {
  const direct = rules.needs ?? [];
  const all = before.filter(
    (one) =>
      direct.includes(one.name) ||
      before.some((other) => direct.includes(other.name) && other.needs.includes(one.name)),
  );
  const target = rules['sends-back'];
  if (target !== undefined && !all.some((one) => one.name === target)) {
    throw new Error(
      `${JOBS_FILE}: "${own}" sends work back to "${target}", so it must also have "needs: ${target}".`,
    );
  }
  return {
    isReadyCheck: rules.use !== undefined,
    model: rules.model,
    name: own,
    needs: all.map((one) => one.name),
    needsApproval: rules.approval ?? false,
    sendsBack: target,
    task:
      rules.use === undefined ? (rules.do ?? DEFAULT_TASK) : writeReadyTask(rules.use, rules.do),
  };
}

function describeStuck(workers: readonly Worker[], left: readonly Worker[]): string {
  const known = new Set(workers.map((one) => one.name));
  for (const { name: own, rules } of left) {
    const unknown = rules.needs?.find((need) => !known.has(need));
    if (unknown !== undefined) {
      return `${JOBS_FILE}: "${own}" needs "${unknown}", but no job with that name does work.`;
    }
  }
  const stuck = left.map((one) => `"${one.name}"`).join(', ');
  return `${JOBS_FILE}: these jobs wait for each other, so none can start: ${stuck}.`;
}

export function findModels(models: Names, model: string | undefined): readonly string[] {
  if (model === undefined) {
    return [];
  }
  const found = model.includes('/') ? [model] : models[model];
  if (found === undefined) {
    throw new Error(`${JOBS_FILE}: there is no model with the name "${model}" under "models".`);
  }
  return found;
}
