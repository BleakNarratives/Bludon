import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { readRecipe, RECIPE_FILE } from '@udon/environment';
import type { Recipe } from '@udon/environment';
import type { CodeHost, ProvenCheck, SandboxProvider } from '@udon/provider-api';
import { findCommit, findProject, openRecord, refuseHome } from '@udon/workspace';
import type { JobRecord, WorkCommit } from '@udon/workspace';

import { findProvider } from './find-provider.ts';
import type { AskRemote } from './find-provider.ts';
import { prove } from './proof.ts';
import type { ProofWork } from './proof.ts';
import { RecipeGate } from './recipe-gate.ts';
import type { GateOptions } from './recipe-gate.ts';

const SHORT_ID = 10;
const NO_CHECKS = `${RECIPE_FILE} names no check that CI can trust. For example:

proof:
  checks:
    lint: bun run lint

"lint" is the name of a job in CI, and the rest is the command that it runs.`;

export interface ProveCommitOptions extends Pick<ProofWork, 'onOutput' | 'onStage'> {
  /** The branch that the work wants to go to. Missing for the usual one of the remote. */
  readonly base: string | undefined;
  readonly dialog: GateOptions['dialog'];
  readonly home: string;
  /** Hears of the proofs. Missing when they stay on this computer. */
  readonly host: CodeHost | undefined;
  readonly onRemote: AskRemote | undefined;
  readonly repo: string;
  readonly sandbox: string;
  readonly sandboxes: readonly SandboxProvider[];
}

interface Order {
  /** Another base than the one of now is fine too. */
  readonly accepts: boolean;
  readonly checks: readonly ProvenCheck[];
  readonly recipe: Recipe;
  readonly text: string;
}

/**
 * Runs the checks of the newest commit, each in a fresh sandbox that has only this commit. Gives
 * false when one of them has no proof at the end.
 */
export async function proveCommit(options: ProveCommitOptions): Promise<boolean> {
  const { home, host, onStage } = options;
  const project = await findProject(options.repo);
  await mkdir(home, { mode: 0o700, recursive: true });
  await refuseHome(project, home);
  const commit = await findCommit(project, options.base);
  const order = await readOrder(commit);
  using record = await openRecord(home);
  if (!record.isTrusted(project)) {
    throw new Error(
      `You did not allow the recipe of this project yet. Read ${RECIPE_FILE}, and then run: udon environment`,
    );
  }
  const proven = await proveAll(options, { commit, order, project, record });
  if (host !== undefined && proven.length > 0) {
    await host.publish({
      base: order.accepts ? undefined : commit.base.id,
      checks: proven,
      commit: commit.id,
      folder: project,
    });
    onStage(`${host.name} knows the proof of: ${proven.map(({ name }) => name).join(', ')}`);
  }
  return proven.length === order.checks.length;
}

/** Gives the checks that have a proof now. */
async function proveAll(
  options: ProveCommitOptions,
  {
    commit,
    order,
    project,
    record,
  }: {
    readonly commit: WorkCommit;
    readonly order: Order;
    readonly project: string;
    readonly record: JobRecord;
  },
): Promise<readonly ProvenCheck[]> {
  const { onOutput, onStage } = options;
  const provider = await findProvider({
    ask: options.onRemote,
    name: options.sandbox,
    project,
    record,
    sandboxes: options.sandboxes,
  });
  const gate = new RecipeGate({
    dialog: options.dialog,
    onNews: ({ reason, title }) => {
      onStage(`${title}: ${reason}`);
    },
    project,
    record,
    waits: true,
  });
  await requireSecrets(gate, order);
  const more = commit.hasMore ? ' Your changes without a commit are not in it.' : '';
  onStage(`Proves the commit ${commit.id.slice(0, SHORT_ID)} for ${commit.base.name}.${more}`);
  await using resources = new AsyncDisposableStack();
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'udon-proof-')));
  resources.defer(async () => rm(root, { force: true, recursive: true }));
  const folder = path.join(root, path.basename(project));
  await commit.copyTo(folder);
  const work = { commit, folder, gate, onOutput, onStage, project, provider, record };
  const proven: ProvenCheck[] = [];
  for (const check of order.checks) {
    if (await prove(work, check)) {
      proven.push(check);
    }
  }
  return proven;
}

/** Reads the commit and not the folder, because CI also knows only the commit. */
async function readOrder(commit: WorkCommit): Promise<Order> {
  const text = await commit.read(RECIPE_FILE);
  if (text === undefined) {
    throw new Error(`The newest commit has no file ${RECIPE_FILE}.`);
  }
  const recipe = readRecipe(text);
  if (recipe.proof === undefined) {
    throw new Error(NO_CHECKS);
  }
  const { 'accepts-old-base': accepts, checks } = recipe.proof;
  const { base } = commit;
  if (!base.isIn && !accepts) {
    throw new Error(
      `${base.name} has commits that your work does not have, so a check would say nothing about the result. Bring them in first: git pull --no-rebase origin ${base.name}`,
    );
  }
  return {
    accepts,
    checks: Object.entries(checks).map(([name, command]) => ({ command, name })),
    recipe,
    text,
  };
}

/** Without a secret, a test can leave itself out and still pass. */
async function requireSecrets(gate: RecipeGate, { recipe, text }: Order): Promise<void> {
  const { secrets } = await gate.load(text, new AbortController().signal);
  const missing = recipe.secrets.filter((name) => !(name in secrets));
  if (missing.length > 0) {
    throw new Error(`There is no proof without these secrets: ${missing.join(', ')}`);
  }
}
