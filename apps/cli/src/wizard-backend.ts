import { mkdir } from 'node:fs/promises';

import {
  addChecks,
  detectProject,
  findChecks,
  findJobsFile,
  findPersonalFile,
  JOBS_FILE,
  readConfig,
  writeChoices,
  writeModelNames,
} from '@udon/config';
import type { ProjectFacts } from '@udon/config';
import {
  changeProjectFile,
  findUsualPlace,
  isSmallModel,
  NO_SANDBOX,
  readProjectFile,
  saveUsualPlace,
} from '@udon/session';
import type { Levels, ModelChoice, WizardBackend, WizardChoices } from '@udon/tui';
import { findProject } from '@udon/workspace';
import { z } from 'zod';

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
import { createToppings, readChecks, readPersonalAnswers } from './toppings.ts';

/** Any model with this word is a good one for the usual work. */
const NORMAL = /(?:^|-)(?:medium|sonnet)(?:-|$)/u;
const NOT_KNOWN = 'not found';
const savedMode = z.object({ mode: z.string() });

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
  const [facts, team, settings, usual, config] = await Promise.all([
    detectProject(project),
    readProjectFile(project),
    readSettings(home),
    findUsualPlace(home, repo),
    readConfig(home),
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
    ...createToppings(home, {
      checks: findChecks(team),
      config,
      isOpen: (place) => (place ?? usual.byRecipe) === NO_SANDBOX,
      mode: savedMode.safeParse(settings).data?.mode ?? 'free',
    }),
    asksAboutProject: isAgain || team === '',
    connectPlace,
    facts: describeFacts(shorten(project), facts),
    listModels,
    listPlaces: async (current) => listPlaces(current === '' ? NO_SANDBOX : current),
    place: usual.isChosen ? usual.place : null,
    preview: async (choices) => preview(home, choices, team),
    save: async (choices) => {
      await savePersonal(home, choices);
      await saveUsualPlace(home, repo, choices.place);
      await changeProjectFile(home, project, (before) =>
        addChecks(before, readChecks(choices.toppings)),
      );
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
  choices: WizardChoices,
  team: string,
): ReturnType<WizardBackend['preview']> {
  const { after, before } = await readPersonal(home, choices);
  const project = addChecks(team, readChecks(choices.toppings));
  return [
    ...describeChange(JOBS_FILE, { after: project, before: team }, 'for the whole team'),
    ...describeChange(shorten(findPersonalFile(home)), { after, before }, 'only for you'),
  ];
}

/** Only the new lines, and nothing when the file stays as it is. */
function describeChange(
  name: string,
  { after, before }: { readonly after: string; readonly before: string },
  owner: string,
): Awaited<ReturnType<WizardBackend['preview']>> {
  if (after === before) {
    return [];
  }
  const old = new Set(before.split('\n'));
  const lines = after
    .split('\n')
    .filter((line) => line !== '' && !line.startsWith('#') && !old.has(line));
  return [
    { lines, name, note: before === '' ? `new, ${owner}` : `${owner}, the rest of it stays` },
  ];
}

async function readPersonal(
  home: string,
  { fleet, levels, toppings }: WizardChoices,
): Promise<{ readonly after: string; readonly before: string }> {
  const file = Bun.file(findPersonalFile(home));
  const before = (await file.exists()) ? await file.text() : '';
  const named = levels === undefined ? before : writeModelNames(before, { ...levels });
  return { after: writeChoices(named, readPersonalAnswers(toppings, fleet)), before };
}

/** The model for hard work also leads each new session. */
async function savePersonal(home: string, choices: WizardChoices): Promise<void> {
  const { levels, theme, toppings } = choices;
  await mkdir(home, { mode: 0o700, recursive: true });
  const { after, before } = await readPersonal(home, choices);
  if (after !== before) {
    await Bun.write(findPersonalFile(home), after);
  }
  const settings = await readSettings(home);
  const kept = typeof settings === 'object' ? settings : {};
  const { mode } = toppings;
  const next = {
    ...kept,
    ...(levels !== undefined && { model: levels.hard }),
    ...(mode !== undefined && { mode }),
    ...(theme !== undefined && { theme }),
  };
  await findSettings(home).write(`${JSON.stringify(next)}\n`);
}
