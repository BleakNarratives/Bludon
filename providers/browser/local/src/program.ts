/** A developer can have settings for their own use, for example a browser with their logins. */
const SETTINGS = /^(?:AGENT_BROWSER|BROWSERBASE|BROWSER_USE|STEEL)_/u;
/** A page can load for a long time, and a step waits for a text. */
const TIMEOUT_MS = 90_000;

export interface Finished {
  readonly isOk: boolean;
  readonly output: string;
}

export interface ProgramOptions {
  /** Not the project, because these programs read settings from the folder where they start. */
  readonly cwd: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly input?: string;
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number;
}

/** Runs a program of the developer, and gives all that it says. */
export async function runProgram(
  command: readonly string[],
  { cwd, env = {}, input = '', signal, timeoutMs = TIMEOUT_MS }: ProgramOptions,
): Promise<Finished> {
  signal?.throwIfAborted();
  const child = Bun.spawn([...command], {
    cwd,
    env: { ...withoutSettings(), ...env },
    stderr: 'pipe',
    stdin: new Blob([input]),
    stdout: 'pipe',
    timeout: timeoutMs,
    windowsHide: true,
    ...(signal && { signal }),
  });
  const [said, problem, code] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  signal?.throwIfAborted();
  return {
    isOk: code === 0,
    output: [said, problem]
      .map((text) => text.trim())
      .join('\n')
      .trim(),
  };
}

function withoutSettings(): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(Bun.env).filter(([name]) => !SETTINGS.test(name)));
}
