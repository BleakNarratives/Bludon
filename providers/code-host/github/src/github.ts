import { runProgram } from '@udon/local-programs';
import type { CodeHost, ProvenCommit } from '@udon/provider-api';

/** The hooks of the developer can run before a push. */
const PUSH_LIMIT_MS = 1_800_000;
/** The programs find the login of the developer with these. Udon does not read it. */
const LOGIN = [
  'GH_CONFIG_DIR',
  'GH_ENTERPRISE_TOKEN',
  'GH_HOST',
  'GH_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
  'GITHUB_TOKEN',
  'GIT_ASKPASS',
  'GIT_SSH_COMMAND',
  'SSH_AGENT_PID',
  'SSH_ASKPASS',
  'SSH_AUTH_SOCK',
];
/** No workflow starts for it. Each new proof replaces it, because only the commit matters. */
const PLACE = 'refs/udon/proof';

/**
 * Writes one commit status for each check. GitHub takes it only from somebody who can write to the
 * repository, and says who it was. `.github/actions/proof` reads it.
 */
export const github: CodeHost = {
  name: 'GitHub',
  publish: async (proven) => {
    if (Bun.which('gh') === null) {
      throw new Error(
        'Udon needs the program "gh" to tell GitHub about a proof: https://cli.github.com',
      );
    }
    const { commit, folder } = proven;
    const origin = await run(['git', 'remote', 'get-url', 'origin'], folder);
    const page = new URL(
      await run(['gh', 'repo', 'view', origin, '--json', 'url', '--jq', '.url'], folder),
    );
    const api = ['gh', 'api', '--hostname', page.hostname, '--silent'];
    const repository = `repos${page.pathname}`;
    const { isOk: isThere } = await ask([...api, `${repository}/commits/${commit}`], folder);
    if (!isThere) {
      // GitHub takes no status for a commit that it does not have. With the push of the branch, CI
      // Would start before the status is there.
      await run(['git', 'push', '--quiet', '--force', 'origin', `${commit}:${PLACE}`], folder);
    }
    for (const [context, description] of describe(proven)) {
      const fields = { context, description, state: 'success' };
      const values = Object.entries(fields).flatMap(([name, value]) => ['-f', `${name}=${value}`]);
      await run(
        [...api, '--method', 'POST', `${repository}/statuses/${commit}`, ...values],
        folder,
      );
    }
  },
};

/** GitHub keeps 140 characters of a description, so the command is only a digest. */
function describe({ base = 'any', checks }: ProvenCommit): readonly (readonly [string, string])[] {
  return checks.map(({ command, name }) => {
    const digest = new Bun.CryptoHasher('sha256').update(command).digest('hex');
    return [`udon/${name}`, `base:${base} command:${digest}`];
  });
}

async function ask(command: readonly string[], cwd: string): ReturnType<typeof runProgram> {
  const env = Object.fromEntries(
    LOGIN.flatMap((name) => {
      const value = Bun.env[name];
      return value === undefined ? [] : [[name, value] as const];
    }),
  );
  return runProgram(command, {
    cwd,
    env: { ...env, GH_PROMPT_DISABLED: '1' },
    timeoutMs: PUSH_LIMIT_MS,
  });
}

async function run(command: readonly string[], cwd: string): Promise<string> {
  const { isOk, output } = await ask(command, cwd);
  if (!isOk) {
    throw new Error(`${command.join(' ')} failed: ${output}`);
  }
  return output;
}
