import { rm } from 'node:fs/promises';
import path from 'node:path';

import type { Prepared } from '@udon/environment';
import type { FileQuestion, UdonEvent } from '@udon/events';
import type { CommandRunner, Sandbox, SandboxProvider } from '@udon/provider-api';
import { copyProject, openSharedFiles } from '@udon/workspace';
import type {
  Delivery,
  JobPlace,
  JobRecord,
  Question,
  SharedFiles,
  SharedFilesOptions,
  Waiting,
} from '@udon/workspace';

import type { AskRecipe } from './approval.ts';
import { prepareSandbox } from './environment.ts';
import type { SandboxEnvironment } from './environment.ts';
import { findCopies, findState } from './job-places.ts';
import { readMachine } from './machine.ts';
import type { Machine } from './machine.ts';

/** Which text a file gets that waits for the developer. */
export type FileChoice = 'agent' | 'developer';

/** The files that the tools of the agent use. */
export interface AgentFiles {
  /** Gives undefined when there is no such file. */
  readonly read: (file: string) => Promise<Uint8Array | undefined>;
  readonly write: (file: string, content: Uint8Array) => Promise<void>;
}

/** What the developer can know about where a session works. */
export interface Place {
  /** The files on this computer. */
  readonly folder: string;
  /** Missing when the agent works in the folder of the developer. */
  readonly sandbox?: Pick<Sandbox, 'folder' | 'isOnSharedMachine'> & {
    /** The provider. */
    readonly name: string;
    readonly machine: Machine;
  };
}

/** Where a session works: in the folder of the developer, or in a sandbox. */
export interface Workplace extends AsyncDisposable {
  /** The folder as the agent knows it. */
  readonly folder: string;
  /** The same files on this computer. */
  readonly ownFolder: string;
  readonly runner: CommandRunner;
  /** Another session has the folder of the developer, so this one works in a copy. */
  readonly isCopy: boolean;
  /** The variables that a command gets. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** Missing where nothing keeps the commands of a recipe away from the computer of the developer. */
  readonly prepare?: (signal?: AbortSignal) => Promise<Prepared>;
  /** Missing when the agent works in the folder of the developer. */
  readonly files?: AgentFiles;
  /** Missing too, because then no file ever waits. */
  readonly settle?: (file: string, choice: FileChoice) => Promise<void>;
  /** Missing when the session works in the project itself, because then it has all files. */
  readonly prepareDelivery?: () => Promise<Delivery>;
  /** The sandbox provider. Null in the folder of the developer. */
  readonly sandbox: string | null;
  readonly describe: () => Place | Promise<Place>;
  /** From now on, the files stay after the session closes. */
  readonly keep: () => void;
  /** The same session opens again at once, so its machine goes on. */
  readonly stayAwake: () => void;
}

export function openOwnFolder(folder: string, runner: CommandRunner): Workplace {
  return {
    describe: () => ({ folder }),
    env: Bun.env,
    folder,
    isCopy: false,
    keep: () => {
      // The files belong to the developer.
    },
    ownFolder: folder,
    runner,
    sandbox: null,
    stayAwake: () => {
      // The computer of the developer does not stop.
    },
    [Symbol.asyncDispose]: async () => {
      // There is nothing to close.
    },
  };
}

export interface SandboxPlaceOptions {
  readonly home: string;
  /** The project of the developer. */
  readonly project: string;
  /** Where the session works. Missing when it needs a copy of the project. */
  readonly folder: string | undefined;
  readonly sessionId: string;
  readonly record: JobRecord;
  readonly provider: SandboxProvider;
  /** Says if the recipe of the project may run. */
  readonly approve: AskRecipe;
  readonly onEvent: (event: UdonEvent) => void;
}

/** Opens the sandbox of a session, and keeps it equal to a folder on this computer. */
export async function openSandboxPlace(options: SandboxPlaceOptions): Promise<Workplace> {
  const { home, project, record, sessionId } = options;
  const saved = record.findJob(sessionId);
  const state = findState(home, sessionId);
  await using undo = new AsyncDisposableStack();
  const folder = options.folder ?? (await createCopy(options, undo));
  const sandbox = await findSandbox(options, saved, undo);
  if (saved === null) {
    undo.defer(async () => rm(state, { force: true, recursive: true }));
  }
  const files = await openFiles(options, { folder, sandbox, state });
  const environment = openRecipe(options, sandbox, { files, folder });
  // The last one in is the first one out: the sync ends before its folders go.
  const cleanup = undo.move();
  let isKept = saved !== null;
  let rest = sandbox.suspend;
  const keep = (): void => {
    isKept = true;
    record.saveJob(sessionId, { folder, provider: options.provider.name, sandbox: sandbox.id });
  };
  if (isKept) {
    keep();
  }
  return {
    describe: async () => describePlace(folder, sandbox, options.provider.name),
    // The variables of the developer can hold secrets. The sandbox has what a shell needs.
    env: {},
    files: createAgentFiles(sandbox, files),
    folder: sandbox.folder,
    isCopy: folder !== project,
    keep,
    ownFolder: folder,
    ...(environment !== undefined && { prepare: environment.prepare }),
    ...(folder !== project && {
      prepareDelivery: async () => files.prepareDelivery(project),
    }),
    runner: files.runner,
    sandbox: options.provider.name,
    settle: async (file, choice) => settle(files, file, choice),
    stayAwake: () => {
      rest = async () => {
        // The next session goes on with it.
      };
    },
    [Symbol.asyncDispose]: async () => {
      await environment?.[Symbol.asyncDispose]();
      await files[Symbol.asyncDispose]();
      await (isKept ? rest() : cleanup.disposeAsync());
    },
  };
}

async function openFiles(
  { onEvent }: SandboxPlaceOptions,
  place: Pick<SharedFilesOptions, 'folder' | 'sandbox' | 'state'>,
): Promise<SharedFiles> {
  return openSharedFiles({
    ...place,
    onError: (error) => {
      onEvent({ reason: describe(error), type: 'sync_failed' });
    },
    onWaiting: (waiting) => {
      onEvent(toWaitingEvent(waiting));
    },
  });
}

/** Without a wall, a recipe would install things on the computer of the developer. */
function openRecipe(
  { approve, onEvent }: SandboxPlaceOptions,
  sandbox: Sandbox,
  { files, folder }: { readonly files: SharedFiles; readonly folder: string },
): SandboxEnvironment | undefined {
  if (sandbox.isOnSharedMachine) {
    return undefined;
  }
  return prepareSandbox(
    files,
    { own: folder, there: sandbox.folder },
    {
      approve,
      onNews: (news) => {
        onEvent({ ...news, type: 'environment' });
      },
    },
  );
}

async function describePlace(folder: string, sandbox: Sandbox, name: string): Promise<Place> {
  return {
    folder,
    sandbox: {
      folder: sandbox.folder,
      isOnSharedMachine: sandbox.isOnSharedMachine,
      machine: await readMachine(sandbox),
      name,
    },
  };
}

async function createCopy(
  { home, project, sessionId }: SandboxPlaceOptions,
  undo: AsyncDisposableStack,
): Promise<string> {
  const folder = path.join(findCopies(home), sessionId, path.basename(project));
  undo.defer(async () => rm(path.dirname(folder), { force: true, recursive: true }));
  await copyProject(project, folder);
  return folder;
}

/** A sandbox can be gone after a while. The record has all files, so a new one gets them. */
async function findSandbox(
  { provider }: SandboxPlaceOptions,
  saved: JobPlace | null,
  undo: AsyncDisposableStack,
): Promise<Sandbox> {
  const earlier = saved === null ? undefined : await provider.reopen(saved.sandbox);
  if (earlier !== undefined) {
    return earlier;
  }
  const sandbox = await provider.create();
  undo.defer(async () => sandbox.destroy());
  return sandbox;
}

function createAgentFiles(sandbox: Sandbox, files: SharedFiles): AgentFiles {
  return {
    read: async (file) => files.work(async () => sandbox.readFile(file)),
    write: async (file, content) => {
      await files.work(async () => sandbox.writeFile(file, content));
    },
  };
}

async function settle(files: SharedFiles, file: string, choice: FileChoice): Promise<void> {
  const question = files.waiting().questions.find((one) => one.path === file);
  if (question === undefined) {
    throw new Error(`Nothing waits in ${file}.`);
  }
  const { mine, theirs } = await files.read(question);
  // A question belongs to one side, and `mine` is the text of that side.
  const isMine = (question.side === 'folder') === (choice === 'developer');
  await files.answer(question, isMine ? mine : theirs);
}

function toWaitingEvent({ questions, ...commits }: Waiting): UdonEvent {
  return { ...commits, questions: questions.map((one) => toEvent(one)), type: 'files_waiting' };
}

function toEvent({ kind, path: file }: Question): FileQuestion {
  return { kind, path: file };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
