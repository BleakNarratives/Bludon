import { lstat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { listLooks, looks, planCares } from './cares.ts';
import type { Care } from './cares.ts';
import { addToFleet, findReviews, fleetRules, readFleetRules } from './fleet-rules.ts';
import type { FleetRules } from './fleet-rules.ts';
import { job, jobName, JOBS_FILE, readJobs } from './jobs.ts';
import type { Jobs } from './jobs.ts';
import { modelNames } from './model-names.ts';
import { listServices, services } from './services.ts';
import type { Service } from './services.ts';
import { parseYaml } from './yaml.ts';

const definition = z.strictObject({
  /** What the team cares about. The agents that watch and the checks of a fleet look for it. */
  cares: looks.default({}),
  fleet: fleetRules.optional(),
  jobs: z.record(jobName, job.nullable()).default({}),
  /** Names for models. A job and `--model` can use them. */
  models: modelNames.default({}),
  /** Services that the agent of each teammate can use over MCP. A login never stands here. */
  services: services.default({}),
});

export interface ProjectJobs extends Jobs {
  readonly cares: readonly Care[];
  /** Missing when the project says nothing that counts for fleets. */
  readonly fleet: FleetRules | undefined;
  readonly services: readonly Service[];
  /** The text of the file. The developer allows exactly this. */
  readonly text: string;
}

interface Read {
  readonly text: string;
  readonly data: z.infer<typeof definition>;
}

/**
 * A project can come from anybody. With a link in place of the file, a model would read a file from
 * outside of the project, and new rules would be written over it.
 */
export async function findJobsFile(project: string): Promise<string> {
  const file = path.join(project, JOBS_FILE);
  for (const one of [path.dirname(file), file]) {
    const [found] = await Promise.allSettled([lstat(one)]);
    if (found.status === 'fulfilled' && found.value.isSymbolicLink()) {
      throw new Error(`${path.relative(project, one)} is a link, so Udon does not use it.`);
    }
  }
  return file;
}

async function readFile(project: string): Promise<Read | undefined> {
  const file = Bun.file(await findJobsFile(project));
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

/** The jobs as the text has them, before Udon puts them in order. */
export function parseJobRules(text: string): Read['data']['jobs'] {
  return parse(text).data.jobs;
}

function findJobs({ data, text }: Read): ProjectJobs {
  const { fleet, jobs, models } = data;
  const cares = listLooks(data.cares);
  const caring = planCares(cares, { models, name: 'team-cares' });
  const { watchers, workers } = readJobs(jobs, models);
  const rules = fleet && readFleetRules(fleet, models);
  return {
    cares,
    fleet: addToFleet(rules, { checks: caring, reviews: findReviews(workers) }),
    services: listServices(data.services),
    text,
    watchers: [...watchers, ...caring],
    workers,
  };
}
