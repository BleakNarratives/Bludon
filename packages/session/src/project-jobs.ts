import { readProjectJobs } from '@udon/config';
import type { ProjectJobs } from '@udon/config';
import { compareTexts, findProject } from '@udon/workspace';
import type { Trust } from '@udon/workspace';

import { Crew } from './crew.ts';
import type { CrewOptions } from './crew.ts';
import { readRule } from './open-ways.ts';
import type { RecipeDialog } from './recipe-gate.ts';

const NOT_ALLOWED =
  'Nobody watches this session, because you did not allow the jobs in .udon/config.yaml.';

const GONE = 'Nobody watches this session, because .udon/config.yaml has no watching job any more.';

export type { Crew } from './crew.ts';

export interface JobsOptions extends Omit<CrewOptions, 'mayUse'> {
  /** Without it, the answer is no. */
  readonly dialog: RecipeDialog | undefined;
  readonly home: string;
  readonly record: Trust;
  /** The folder where the developer started the session. The agent can work in a copy. */
  readonly repo: string;
}

/**
 * Opens the agents that the project describes. They cost model calls and read all of the work, so
 * the developer allows each text of them once. The session waits for that, because else the agent
 * would start its first job without them.
 */
export async function openCrew(options: JobsOptions): Promise<Crew> {
  const { home, providers, repo } = options;
  const mayUse = await readRule({ home, project: repo, providers });
  const crew = new Crew({ ...options, mayUse });
  await startJobs(crew, options);
  return crew;
}

async function startJobs(crew: Crew, options: JobsOptions): Promise<void> {
  const { onEvent, record, repo } = options;
  const project = await findProject(repo);
  let jobs: ProjectJobs | undefined;
  try {
    jobs = await readProjectJobs(project);
  } catch (error) {
    const problem = error instanceof Error ? error.message : String(error);
    onEvent({ names: [], problem, type: 'watchers' });
    return;
  }
  if (jobs === undefined || jobs.watchers.length === 0) {
    if (hasText(record.trustedJobs(project))) {
      onEvent({ names: [], problem: GONE, type: 'watchers' });
      record.trustJobs(project, '');
    }
    return;
  }
  if (record.trustedJobs(project) === jobs.text) {
    await crew.start(jobs.watchers);
    return;
  }
  await askFirst(crew, options, { jobs, project });
}

async function askFirst(
  crew: Crew,
  { dialog, onEvent, record }: JobsOptions,
  { jobs, project }: { readonly jobs: ProjectJobs; readonly project: string },
): Promise<void> {
  const { signal } = crew;
  const { text, watchers } = jobs;
  const before = record.trustedJobs(project);
  const question = {
    ...(hasText(before) && { changes: compareTexts(before, text) }),
    isFirst: !hasText(before),
    kind: 'jobs',
    recipe: text,
    secrets: [],
  } as const;
  const isAllowed = (await dialog?.allow(question, signal).catch(() => false)) ?? false;
  if (signal.aborted) {
    return;
  }
  if (isAllowed) {
    record.trustJobs(project, text);
    await crew.start(watchers);
  } else {
    onEvent({ names: [], problem: NOT_ALLOWED, type: 'watchers' });
  }
}

/** The text is empty after the jobs of a project went away. */
function hasText(trusted: string | null): trusted is string {
  return trusted !== null && trusted !== '';
}
