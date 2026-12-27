import { parseDocument } from 'yaml';

import { parsePersonal } from './personal.ts';
import type { Config } from './personal.ts';
import { parseJobRules, parseProjectJobs } from './project.ts';
import { READY_NAMES } from './ready-jobs.ts';
import type { ReadyName } from './ready-jobs.ts';

/** The first text of `.udon/config.yaml`. It has no rules yet, so nobody needs to allow it. */
export const NEW_PROJECT_CONFIG = `# How Udon works in this project. The file belongs to git, so the whole team shares it.
#
# In the chat, "/fleet setup" writes rules for many agents that work at the same moment.
# In the chat, "/care" and your words let agents watch for what matters to you.
# In the shell, "udon setup" lets the agent describe the sandbox of this project.
`;

/** What the wizard can change in the personal file, apart from the models. */
export type PersonalChoices = Partial<
  Pick<
    Config,
    | 'browser'
    | 'check-after-turn'
    | 'computer'
    | 'memory'
    | 'notifications'
    | 'search'
    | 'side-notes'
    | 'spending'
    | 'start-fleet'
  >
>;

/** The checks that the jobs of this text have already. A job with the same name counts too. */
export function findChecks(text: string): readonly ReadyName[] {
  const jobs = Object.entries(parseJobRules(text));
  return READY_NAMES.filter((name) => jobs.some(([key, job]) => key === name || job?.use === name));
}

/**
 * Puts these checks into the text of the project file, and keeps all the rest with its comments.
 * They run in a flow, and at the end of a fleet. An empty text gets the comments of a new file.
 */
export function addChecks(before: string, checks: readonly ReadyName[]): string {
  const start = before === '' ? NEW_PROJECT_CONFIG : before;
  const there = findChecks(start);
  const added = checks.filter((name) => !there.includes(name));
  if (added.length === 0) {
    return start;
  }
  const document = parseDocument(start);
  if (parseProjectJobs(start).workers.length === 0) {
    // A check needs a job that does the work.
    document.setIn(['jobs', 'build'], { do: 'Do what the developer asks for.' });
  }
  for (const name of added) {
    document.setIn(['jobs', name], { use: name });
  }
  const text = document.toString({ lineWidth: 0 });
  parseProjectJobs(text);
  return text;
}

/** Puts these choices into the text of the personal file, and keeps all the rest with its comments. */
export function writeChoices(before: string, choices: PersonalChoices): string {
  const now = new Map<string, unknown>(Object.entries(parsePersonal(before)));
  const changed = Object.entries(choices).filter(
    ([name, value]) => !Bun.deepEquals(now.get(name), value),
  );
  if (changed.length === 0) {
    return before;
  }
  const document = parseDocument(before);
  for (const [name, value] of changed) {
    document.set(name, value);
  }
  const text = document.toString();
  parsePersonal(text);
  return text;
}

/**
 * Puts the names of models into the text of the personal file, and keeps all the rest with its
 * comments. A name that starts with the same model already stays as it is, with its other models.
 */
export function writeModelNames(before: string, names: Readonly<Record<string, string>>): string {
  const { models } = parsePersonal(before);
  const changed = Object.entries(names).filter(
    ([name, model]) => !Object.hasOwn(models, name) || models[name]?.[0] !== model,
  );
  if (changed.length === 0) {
    return before;
  }
  const document = parseDocument(before);
  for (const [name, model] of changed) {
    document.setIn(['models', name], model);
  }
  const text = document.toString();
  parsePersonal(text);
  return text;
}
