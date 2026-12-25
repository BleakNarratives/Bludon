import path from 'node:path';

import { z } from 'zod';

import { job, jobName, JOBS_FILE, readJobs } from './jobs.ts';
import type { Jobs } from './jobs.ts';
import { modelNames } from './model-names.ts';
import { parseYaml } from './yaml.ts';

const definition = z.strictObject({
  jobs: z.record(jobName, job.nullable()).default({}),
  /** Names for models. A job and `--model` can use them. */
  models: modelNames.default({}),
});

export interface ProjectJobs extends Jobs {
  /** The text of the file. The developer allows exactly this. */
  readonly text: string;
}

interface Read {
  readonly text: string;
  readonly data: z.infer<typeof definition>;
}

async function readFile(project: string): Promise<Read | undefined> {
  const file = Bun.file(path.join(project, JOBS_FILE));
  if (!(await file.exists())) {
    return undefined;
  }
  return parse(await file.text());
}

function parse(text: string): Read {
  const result = definition.safeParse(parseYaml(text, JOBS_FILE));
  if (!result.success) {
    throw new Error(`${JOBS_FILE} is not valid:\n${z.prettifyError(result.error)}`);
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
  return read === undefined ? undefined : findJobs(read);
}

/** Reads the same from a text that the file had before. */
export function parseProjectJobs(text: string): ProjectJobs {
  return findJobs(parse(text));
}

function findJobs({ data, text }: Read): ProjectJobs {
  return { ...readJobs(data.jobs, data.models), text };
}
