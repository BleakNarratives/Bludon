import path from 'node:path';

/** Git writes the names of its author into each commit. The real author of a change is the side. */
export const UDON = { email: 'udon@localhost', name: 'Udon' };
const IDENTITY = {
  GIT_AUTHOR_EMAIL: UDON.email,
  GIT_AUTHOR_NAME: UDON.name,
  GIT_COMMITTER_EMAIL: UDON.email,
  GIT_COMMITTER_NAME: UDON.name,
};
const INHERITED = ['HOME', 'PATH', 'TMPDIR', 'XDG_CONFIG_HOME'];

export interface GitOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: Uint8Array | string;
  /** Where git starts. Missing in the folder that it works on. */
  readonly folder?: string;
  /** Exit codes that are an answer and no failure. */
  readonly answers?: readonly number[];
}

export interface GitResult {
  readonly exitCode: number;
  readonly output: Buffer;
}

export type Git = (args: readonly string[], options?: GitOptions) => Promise<GitResult>;

/**
 * Settings for a repository that only Udon uses. It must keep each byte as it is on the disk,
 * and it must not run what the developer set up for their own repository.
 */
export const PRIVATE_SETTINGS = `
[core]
  autocrlf = false
  fsmonitor = false
  hooksPath = /dev/null
  untrackedCache = true
[gc]
  auto = 0
[merge]
  renameLimit = 5000
`;
export const PRIVATE_ATTRIBUTES = '* -text -eol -filter -ident -working-tree-encoding !merge\n';

/** The variables for a git that works on `folder` with a repository somewhere else. */
export function gitVariables(repository: string, folder: string): Record<string, string> {
  return {
    ...IDENTITY,
    GIT_DIR: repository,
    GIT_LITERAL_PATHSPECS: '1',
    GIT_WORK_TREE: folder,
    LC_ALL: 'C',
  };
}

/**
 * The git in the path of macOS is a small program that first looks for the real one.
 * Udon starts git many times for one save, so it asks once and starts the real one itself.
 */
const realGit = Promise.withResolvers<string>();
let isLookingForGit = false;

async function findGit(): Promise<string> {
  if (!isLookingForGit) {
    if (Bun.which('git') === null) {
      throw new Error('Udon needs git. Install it first: https://git-scm.com/downloads');
    }
    isLookingForGit = true;
    const child = Bun.spawn(['git', '--exec-path'], { stdout: 'pipe', windowsHide: true });
    const folder = await child.stdout.text();
    const file = path.join(folder.trim(), 'git');
    realGit.resolve((await Bun.file(file).exists()) ? file : 'git');
  }
  return realGit.promise;
}

/** Runs git on this computer, and never with the variables of a git that started Udon. */
export function openGit(repository: string, folder: string): Git {
  return createGit(folder, gitVariables(path.resolve(repository), path.resolve(folder)));
}

export function createGit(folder: string, variables: Readonly<Record<string, string>>): Git {
  const inherited = Object.fromEntries(INHERITED.map((name) => [name, Bun.env[name]]));
  return async (args, { answers = [0], env = {}, folder: start = folder, input = '' } = {}) => {
    const child = Bun.spawn([await findGit(), ...args], {
      cwd: start,
      env: { ...inherited, ...variables, ...env },
      stderr: 'pipe',
      stdin: new Blob([input]),
      stdout: 'pipe',
      windowsHide: true,
    });
    const [output, errors, exitCode] = await Promise.all([
      child.stdout.bytes(),
      child.stderr.text(),
      child.exited,
    ]);
    if (!answers.includes(exitCode)) {
      throw new Error(`git ${args[0]} failed: ${errors.trim() || `exit code ${exitCode}`}`);
    }
    return { exitCode, output: Buffer.from(output) };
  };
}

export async function readLine(result: Promise<GitResult>): Promise<string> {
  const { output } = await result;
  return output.toString().trim();
}
