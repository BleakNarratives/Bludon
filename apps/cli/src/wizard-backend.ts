import { mkdir } from 'node:fs/promises';

import {
  detectProject,
  findJobsFile,
  findPersonalFile,
  JOBS_FILE,
  readConfig,
  writeModelNames,
} from '@udon/config';
import type { ProjectFacts } from '@udon/config';
import {
  createProjectFile,
  findUsualPlace,
  isSmallModel,
  NO_SANDBOX,
  saveUsualPlace,
} from '@udon/session';
import type { Levels, ModelChoice, WizardBackend, WizardChoices } from '@udon/tui';
import { findProject } from '@udon/workspace';

import {
  chooseModel,
  findSettings,
  FOR_AGENT,
  hasChosenModel,
  readSettings,
  shorten,
} from './home.ts';
import { createModelBackend } from './model-backend.ts';
import { createPlaceBackend } from './place-backend.ts';

/** Any model with this word is a good one for the usual work. */
const NORMAL = /(?:^|-)(?:medium|sonnet)(?:-|$)/u;
const NOT_KNOWN = 'not found';

/** The first start in a project asks, and so does a teammate who has no model yet. */
export async function needsWizard(home: string, repo: string, model?: string): Promise<boolean> {
  if (Bun.env['UDON_SETUP'] === 'off' || Bun.env[FOR_AGENT] === '1') {
    return false;
  }
  return !(await hasProjectFile(repo)) || !(await hasChosenModel(home, model));
}

async function hasProjectFile(repo: string): Promise<boolean> {
  return Bun.file(await findJobsFile(await findProject(repo))).exists();
}

/** What the first start asks, and what it writes. `isAgain` shows all steps. */
export async function createWizardBackend(
  home: string,
  repo: string,
  { isAgain, model }: { readonly isAgain: boolean; readonly model: string | undefined },
): Promise<WizardBackend> {
  const project = await findProject(repo);
  const [facts, hasFile, settings, usual] = await Promise.all([
    detectProject(project),
    hasProjectFile(repo),
    readSettings(home),
    findUsualPlace(home, repo),
  ]);
  const models = createModelBackend(home, repo);
  // A name of the developer stands for models, so it is no model for another name.
  const listModels = async (): Promise<readonly ModelChoice[]> => {
    const all = await models.listModels();
    return all.filter(({ id }) => id.includes('/'));
  };
  const { connectPlace, listPlaces } = createPlaceBackend(home);
  return {
    ...models,
    asksAboutProject: isAgain || !hasFile,
    connectPlace,
    facts: describeFacts(shorten(project), facts),
    listModels,
    listPlaces: async (current) => listPlaces(current === '' ? NO_SANDBOX : current),
    place: usual.isChosen ? usual.place : null,
    preview: async (choices) => preview(home, choices, hasFile),
    save: async (choices) => {
      await savePersonal(home, choices);
      await saveUsualPlace(home, repo, choices.place);
      await createProjectFile(home, project);
    },
    settings,
    suggestLevels: async (hard) => {
      const [all, { models: names }, usualModel] = await Promise.all([
        listModels(),
        readConfig(home),
        chooseModel(home, model),
      ]);
      const own = hard === undefined ? names : {};
      return suggestLevels(all, own, hard ?? names['hard']?.[0] ?? usualModel);
    },
  };
}

function describeFacts(folder: string, facts: ProjectFacts): WizardBackend['facts'] {
  const { languages, lint, packages, rules, test } = facts;
  return [
    { name: 'folder', text: folder },
    { name: 'language', text: languages.join(', ') || NOT_KNOWN },
    ...(packages === undefined ? [] : [{ name: 'packages', text: packages }]),
    { name: 'tests', text: test ?? NOT_KNOWN },
    ...(lint === undefined ? [] : [{ name: 'lint', text: lint }]),
    { name: 'rules', text: rules.join(', ') || 'none yet' },
  ];
}

/** The names of the developer win. For the others, the work goes to no other provider. */
function suggestLevels(
  models: readonly ModelChoice[],
  names: Readonly<Record<string, readonly string[]>>,
  wanted: string,
): Levels | undefined {
  const ids = models.map(({ id }) => id);
  const hard = ids.find((id) => id === wanted) ?? ids.find((id) => !isSmallModel(nameOf(id)));
  if (hard === undefined) {
    return undefined;
  }
  const near = ids
    .filter((id) => makerOf(id) === makerOf(hard))
    .toSorted((one, other) => other.localeCompare(one, 'en', { numeric: true }));
  const choose = (level: string, fits: (name: string) => boolean): string =>
    ids.find((id) => id === names[level]?.[0]) ?? near.find((id) => fits(nameOf(id))) ?? hard;
  return {
    hard,
    normal: choose('normal', (name) => NORMAL.test(name)),
    simple: choose('simple', isSmallModel),
  };
}

function nameOf(id: string): string {
  return id.slice(id.indexOf('/') + 1);
}

/** The provider and the maker: `openrouter/anthropic/claude` for `openrouter/anthropic/claude-opus-5-6`. */
function makerOf(id: string): string {
  return `${id.slice(0, id.indexOf('/'))}/${nameOf(id).split('-', 1)[0]}`;
}

async function preview(
  home: string,
  { levels }: WizardChoices,
  hasFile: boolean,
): ReturnType<WizardBackend['preview']> {
  const { after, before } = await readPersonal(home, levels);
  const old = new Set(before.split('\n'));
  const isNew = before === '';
  return [
    ...(hasFile
      ? []
      : [{ lines: [], name: JOBS_FILE, note: 'new, for the whole team, goes into git' }]),
    ...(after === before
      ? []
      : [
          {
            lines: after.split('\n').filter((line) => line !== '' && !old.has(line)),
            name: shorten(findPersonalFile(home)),
            note: isNew ? 'new, only for you' : 'only for you, the rest of it stays',
          },
        ]),
  ];
}

async function readPersonal(
  home: string,
  levels: Levels | undefined,
): Promise<{ readonly after: string; readonly before: string }> {
  const file = Bun.file(findPersonalFile(home));
  const before = (await file.exists()) ? await file.text() : '';
  return { after: levels === undefined ? before : writeModelNames(before, { ...levels }), before };
}

/** The model for hard work also leads each new session. */
async function savePersonal(home: string, { levels }: WizardChoices): Promise<void> {
  if (levels === undefined) {
    return;
  }
  await mkdir(home, { mode: 0o700, recursive: true });
  const { after, before } = await readPersonal(home, levels);
  if (after !== before) {
    await Bun.write(findPersonalFile(home), after);
  }
  const settings = await readSettings(home);
  const kept = typeof settings === 'object' ? settings : {};
  await findSettings(home).write(`${JSON.stringify({ ...kept, model: levels.hard })}\n`);
}
