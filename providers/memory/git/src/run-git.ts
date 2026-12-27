import { pickVariables } from '@udon/local-programs';

/** A server that does not answer must not hold a session. */
const TIMEOUT_MS = 30_000;
/** Settings of the developer for their own repositories must not run or change anything here. */
const SETTINGS = [
  'core.hooksPath=/dev/null',
  'core.quotePath=false',
  // Several sessions can use the same copy.
  'core.filesRefLockTimeout=5000',
  'gc.auto=0',
  'maintenance.auto=false',
  // Git must not make up a name. The others have to know who wrote something.
  'user.useConfigOnly=true',
].flatMap((setting) => ['-c', setting]);
/** Nobody sees a question of git here, and ssh would write it over the screen. */
const QUIET_SSH = '-oBatchMode=yes -oConnectTimeout=10';

export interface GitOptions {
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: string;
  readonly signal?: AbortSignal | undefined;
}

export interface GitAnswer {
  readonly isOk: boolean;
  readonly output: Buffer;
  /** What git says about a failure. */
  readonly problem: string;
}

/** Runs git on this computer, with the logins that the developer has already. */
export async function runGit(
  repository: string,
  args: readonly string[],
  { env = {}, input = '', signal }: GitOptions = {},
): Promise<GitAnswer> {
  const agent = Bun.env['SSH_AUTH_SOCK'];
  const child = Bun.spawn(['git', ...SETTINGS, `--git-dir=${repository}`, ...args], {
    env: {
      ...pickVariables(),
      ...(agent !== undefined && { SSH_AUTH_SOCK: agent }),
      // Some other ways of git run a command that stands in the address.
      GIT_ALLOW_PROTOCOL: 'file:https:ssh',
      GIT_TERMINAL_PROMPT: '0',
      LC_ALL: 'C',
      ...env,
    },
    stderr: 'pipe',
    stdin: new Blob([input]),
    stdout: 'pipe',
    timeout: TIMEOUT_MS,
    windowsHide: true,
    ...(signal && { signal }),
  });
  const [output, problem, code] = await Promise.all([
    child.stdout.bytes(),
    child.stderr.text(),
    child.exited,
  ]);
  return {
    isOk: code === 0,
    output: Buffer.from(output),
    problem: problem.trim() || `git ${args[0]} did not answer in time`,
  };
}

/** For a step that only fails when something is broken. */
export async function askGit(
  repository: string,
  args: readonly string[],
  options?: GitOptions,
): Promise<Buffer> {
  const { isOk, output, problem } = await runGit(repository, args, options);
  if (!isOk) {
    throw new Error(problem);
  }
  return output;
}

/** The developer can have an ssh of their own in the settings of git. */
export async function findSsh(repository: string): Promise<Record<string, string>> {
  const { output } = await runGit(repository, ['config', 'core.sshCommand']);
  return { GIT_SSH_COMMAND: `${output.toString().trim() || 'ssh'} ${QUIET_SSH}` };
}
