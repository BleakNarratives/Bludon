import { realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readConfig } from './personal.ts';
import { readProjectModels } from './project.ts';

/** Which accounts a project may use. */
export interface Accounts {
  /** Those of each provider, in the order of the developer. */
  readonly names: Readonly<Record<string, readonly string[]>>;
  /** The project has its own list, so its work goes to no provider that is not in it. */
  readonly isClosed: boolean;
}

/**
 * The accounts of a project replace the usual ones, so its work never goes to another account. A
 * folder in the config also stands for the projects in it, and the nearest folder wins.
 */
export async function readAccounts(home: string, project: string): Promise<Accounts> {
  const { accounts, projects } = await readConfig(home);
  const folders = await Promise.all(
    Object.entries(projects).map(async ([name, own]) => ({ folder: await findFolder(name), own })),
  );
  const [nearest] = folders
    .filter(({ folder }) => project === folder || project.startsWith(`${folder}${path.sep}`))
    .toSorted((one, other) => other.folder.length - one.folder.length);
  return nearest === undefined
    ? { isClosed: false, names: accounts }
    : { isClosed: true, names: nearest.own.accounts };
}

/**
 * The names that the developer and the project gave to models. Those of the developer win, so a
 * repository cannot send their work to another model behind a name that they know.
 */
export async function readModelNames(
  home: string,
  project: string,
): Promise<Readonly<Record<string, readonly string[]>>> {
  const { models } = await readConfig(home);
  return { ...(await readProjectModels(project)), ...models };
}

export interface NamedModels {
  readonly models: readonly string[];
  /** The developer did not write this name themself. */
  readonly isFromProject: boolean;
}

/** The models with this name, in their order. */
export async function readModelName(
  home: string,
  project: string,
  name: string,
): Promise<NamedModels> {
  const names = await readModelNames(home, project);
  const found = Object.hasOwn(names, name) ? names[name] : undefined;
  if (found === undefined) {
    const known = Object.keys(names);
    const others = known.length === 0 ? '' : ` Your names: ${known.join(', ')}.`;
    throw new Error(
      `"${name}" is not a model. Write it as <provider>/<model>, or use a name from your config.${others} See: udon models`,
    );
  }
  const { models } = await readConfig(home);
  return { isFromProject: !Object.hasOwn(models, name), models: found };
}

/** A link can lead to the project. */
async function findFolder(name: string): Promise<string> {
  const folder = path.resolve(name.replace(/^~(?=\/|$)/u, os.homedir()));
  return realpath(folder).catch(() => folder);
}
