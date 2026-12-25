import path from 'node:path';

import { z } from 'zod';

import { modelNames } from './model-names.ts';
import { parseYaml } from './yaml.ts';

const FILE = path.join('.udon', 'config.yaml');

const action = z.enum(['note', 'stop']);
const topic = z.enum(['message', 'thinking', 'tool-call']);

const job = z.strictObject({
  /** A note reaches the other agent after its step. A stop breaks off the step that runs now. */
  can: z.array(action).nonempty().default(['note', 'stop']),
  /** What it watches for, in the words of the developer. */
  'look-for': z.string().trim().nonempty().optional(),
  /** `<provider>/<model>`. Without it, a small model of the session's own provider does the job. */
  model: z.string().optional(),
  /** What makes it look. It always reads all of the stream. */
  on: z.array(topic).nonempty().default(['message', 'thinking', 'tool-call']),
  /** The job that it follows. A job without it does the work itself. */
  watch: z.string().optional(),
});

const definition = z.strictObject({
  jobs: z.record(z.string(), job.nullable()).default({}),
  /** Names for models. A job and `--model` can use them. */
  models: modelNames.default({}),
});

export type Topic = z.infer<typeof topic>;

/** An agent that follows the work of another one while it happens. */
export interface WatchJob {
  readonly name: string;
  readonly canStop: boolean;
  readonly lookFor: string;
  /** The first one that is connected does the job. Empty for a small model of the session. */
  readonly models: readonly string[];
  readonly on: readonly Topic[];
}

export interface ProjectJobs {
  /** The text of the file. The developer allows exactly this. */
  readonly text: string;
  readonly watchers: readonly WatchJob[];
}

interface Read {
  readonly text: string;
  readonly data: z.infer<typeof definition>;
}

async function readFile(project: string): Promise<Read | undefined> {
  const file = Bun.file(path.join(project, FILE));
  if (!(await file.exists())) {
    return undefined;
  }
  const text = await file.text();
  const result = definition.safeParse(parseYaml(text, FILE));
  if (!result.success) {
    throw new Error(`${FILE} is not valid:\n${z.prettifyError(result.error)}`);
  }
  return { data: result.data, text };
}

/** The names that a project gives to models. */
export async function readProjectModels(
  project: string,
): Promise<Readonly<Record<string, readonly string[]>>> {
  const read = await readFile(project);
  return read?.data.models ?? {};
}

/** Reads how the sessions of a project work. Gives nothing when the project does not say it. */
export async function readProjectJobs(project: string): Promise<ProjectJobs | undefined> {
  const read = await readFile(project);
  if (read === undefined) {
    return undefined;
  }
  const { data, text } = read;
  const jobs = Object.entries(data.jobs).map(([name, one]) => ({
    name,
    rules: one ?? job.parse({}),
  }));

  const workers = jobs.filter(({ rules }) => rules.watch === undefined);
  const watchers = jobs.filter(({ rules }) => rules.watch !== undefined);
  const [worker] = workers;
  if (jobs.length > 0 && (worker === undefined || workers.length > 1)) {
    throw new Error(`${FILE} needs exactly one job without "watch" for now. It does the work.`);
  }
  if (worker?.rules.model !== undefined) {
    throw new Error(
      `${FILE}: "${worker.name}" does the work, and you choose its model with: udon --model <name>`,
    );
  }
  return {
    text,
    watchers: watchers.map(({ name, rules }) => {
      const { can, 'look-for': lookFor, model, on, watch } = rules;
      if (watch !== worker?.name) {
        throw new Error(
          `${FILE}: "${name}" watches "${watch}", but it can only watch "${worker?.name}".`,
        );
      }
      if (lookFor === undefined) {
        throw new Error(
          `${FILE}: "${name}" needs "look-for", so that it knows what matters to you.`,
        );
      }
      return {
        canStop: can.includes('stop'),
        lookFor,
        models: findModels(data.models, model),
        name,
        on,
      };
    }),
  };
}

function findModels(
  names: z.infer<typeof modelNames>,
  model: string | undefined,
): readonly string[] {
  if (model === undefined) {
    return [];
  }
  const found = model.includes('/') ? [model] : names[model];
  if (found === undefined) {
    throw new Error(`${FILE}: there is no model with the name "${model}" under "models".`);
  }
  return found;
}
