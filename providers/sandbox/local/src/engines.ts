import { availableParallelism } from 'node:os';

import type { Readiness } from '@udon/provider-api';

const CHECK_LIMIT_MS = 5000;

/** A program that runs containers. Their commands are almost the same. */
export interface Engine {
  /** The part after `local:`. */
  readonly name: string;
  readonly title: string;
  readonly program: string;
  /** Ends with 0 only when the engine runs. */
  readonly check: readonly string[];
  /** What the developer does when it does not run. */
  readonly start: string;
  /**
   * Two containers can share a network. One sets the rules, and the agent runs in the other.
   * Without this, a command can reach the servers of the computer.
   */
  readonly closesHost: boolean;
  /** How it makes an image of a container, and tells about its images. */
  readonly images: 'apple' | 'docker';
  /** Extra options for a new container. */
  readonly options: readonly string[];
  /**
   * Gives a container a network of its own. The settings of the developer can say something else,
   * and then the rules would close the network of their computer.
   */
  readonly network: readonly string[];
}

/** A program with the rights of another user cannot give them to the agent. */
const LIMITS = ['--security-opt', 'no-new-privileges'] as const;

export const DOCKER: Engine = {
  check: ['version', '--format', '{{.Server.Version}}'],
  closesHost: true,
  images: 'docker',
  name: 'docker',
  network: ['--network', 'bridge'],
  options: LIMITS,
  program: 'docker',
  start: 'Start Docker.',
  title: 'Docker',
};

export const PODMAN: Engine = {
  check: ['info'],
  closesHost: true,
  images: 'docker',
  name: 'podman',
  network: ['--network', 'private'],
  options: [...LIMITS, '--pid', 'private', '--ipc', 'private'],
  program: 'podman',
  start:
    process.platform === 'linux' ? 'Check "podman info".' : 'Start it with "podman machine start".',
  title: 'Podman',
};

const CPU_SHARE = 0.5;

/** Each container has a small machine of its own, and the default of 1 GB is too small for most work. */
export const APPLE: Engine = {
  check: ['system', 'status'],
  closesHost: false,
  images: 'apple',
  name: 'apple',
  network: [],
  options: ['--memory', '4G', '--cpus', String(Math.ceil(availableParallelism() * CPU_SHARE))],
  program: 'container',
  start: 'Start it with "container system start".',
  title: 'Apple container',
};

const MISSING = /no such|not found/iu;

export interface EngineResult {
  readonly errors: string;
  readonly exitCode: number;
  readonly output: Uint8Array;
}

export async function isReady({ check, program }: Engine, limitMs?: number): Promise<boolean> {
  if (Bun.which(program) === null) {
    return false;
  }
  const child = Bun.spawn([program, ...check], {
    stderr: 'ignore',
    stdin: 'ignore',
    stdout: 'ignore',
    windowsHide: true,
    ...(limitMs !== undefined && { timeout: limitMs }),
  });
  return (await child.exited) === 0;
}

/** Runs one command of the engine and gives what came out. */
export async function ask(
  { program }: Engine,
  args: readonly string[],
  input: Uint8Array = new Uint8Array(),
): Promise<EngineResult> {
  const child = Bun.spawn([program, ...args], {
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
  return { errors, exitCode, output };
}

/** Somebody waits for this answer, so an engine that hangs counts as one that does not run. */
export async function checkEngine(engine: Engine): Promise<Readiness> {
  if (Bun.which(engine.program) === null) {
    return { help: `${engine.title} is not installed on this computer.`, state: 'missing' };
  }
  return (await isReady(engine, CHECK_LIMIT_MS))
    ? { state: 'ready' }
    : { help: `${engine.title} does not run. ${engine.start}`, state: 'off' };
}

/** A clear reason, because "exit 1" does not tell the developer that the engine is off. */
export async function explain(engine: Engine, errors: string): Promise<Error> {
  if (Bun.which(engine.program) === null) {
    return new Error(`${engine.title} is not installed on this computer.`);
  }
  return (await isReady(engine))
    ? new Error(`${engine.title} could not do it: ${errors.trim()}`)
    : new Error(`${engine.title} does not run. ${engine.start}`);
}

export async function requireReady(engine: Engine): Promise<void> {
  if (!(await isReady(engine))) {
    throw await explain(engine, '');
  }
}

/** Says if a container is there. It throws when the engine cannot tell. */
export async function isThere(engine: Engine, name: string): Promise<boolean> {
  await requireReady(engine);
  const { errors, exitCode } = await ask(engine, ['inspect', name]);
  if (exitCode !== 0 && !MISSING.test(errors)) {
    throw await explain(engine, errors);
  }
  return exitCode === 0;
}

/** Runs one command of the engine that has to work. */
export async function must(engine: Engine, args: readonly string[]): Promise<void> {
  const { errors, exitCode } = await ask(engine, args);
  if (exitCode !== 0) {
    throw await explain(engine, errors);
  }
}
