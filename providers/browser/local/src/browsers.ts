import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type { AbilityImage, BrowserProvider, Readiness } from '@udon/provider-api';

import { runProgram } from './program.ts';
import { writeStep } from './steps.ts';

const VERSION = '0.45.1';
const MAX_CHARS = '12000';
const INSTALL_MS = 900_000;
const CHECK_MS = 10_000;

/** Both programs know the same commands, because Ardia took them from agent-browser. */
interface Program {
  /** The program and its first words. Nothing when it is not installed. */
  readonly find: () => Promise<readonly string[] | undefined>;
  /** Several steps for one call. */
  readonly writeSteps: (steps: readonly (readonly string[])[]) => string;
  readonly mark: readonly string[];
}

/** The browsers on this computer that an agent can use. The first one is the usual one. */
export function createBrowsers(home: string): readonly BrowserProvider[] {
  return [createAgentBrowser(home), createArdia()];
}

/** A Chrome of its own that knows no login of the developer. Nobody sees its window. */
function createAgentBrowser(home: string): BrowserProvider {
  const tools = path.join(home, 'tools');
  const program: Program = {
    find: async () => {
      const own = path.join(tools, 'node_modules', '@agent-browser', namePackage(), 'bin');
      const file = path.join(own, `agent-browser${process.platform === 'win32' ? '.exe' : ''}`);
      const found = (await Bun.file(file).exists()) ? file : Bun.which('agent-browser');
      return found === null ? undefined : [found];
    },
    mark: [],
    writeSteps: (steps) => JSON.stringify(steps),
  };
  const add = ['add', '--cwd', tools, '--exact', `agent-browser@${VERSION}`];
  return {
    ...createCalls(program),
    about: 'A clean Chrome without your logins. It works out of sight.',
    check: async () => ({ state: (await program.find()) === undefined ? 'missing' : 'ready' }),
    install: {
      command: `bun ${add.join(' ')}\nagent-browser install`,
      run: async () => {
        // The compiled Udon has no package manager inside.
        const bun = Bun.isStandaloneExecutable ? Bun.which('bun') : process.execPath;
        if (bun === null) {
          throw new Error('Install Bun first: https://bun.com. Then choose this again.');
        }
        const manifest = Bun.file(path.join(tools, 'package.json'));
        if (!(await manifest.exists())) {
          // Bun then installs here, not in a project further up.
          await manifest.write(`${JSON.stringify({ private: true })}\n`);
        }
        await install([bun, ...add], tools);
        const found = await program.find();
        await install([...(found ?? ['agent-browser']), 'install'], tools);
      },
    },
    name: 'agent-browser',
    title: 'agent-browser',
  };
}

/** The browser that the developer uses, with their logins. The agent gets tabs of its own there. */
function createArdia(): BrowserProvider {
  const program: Program = {
    find: async () => {
      // Ardia puts its program there, and not every shell looks into this folder.
      const usual = path.join(homedir(), '.local', 'bin', 'ardia');
      const found = Bun.which('ardia') ?? ((await Bun.file(usual).exists()) ? usual : null);
      return found === null ? undefined : [found, 'browse'];
    },
    mark: ['--'],
    writeSteps: (steps) => steps.map((step) => JSON.stringify(step)).join('\n'),
  };
  const brew = process.platform === 'darwin' ? Bun.which('brew') : null;
  return {
    ...createCalls(program),
    about: 'Your own browser with all your logins. The agent gets tabs of its own.',
    check: async () => checkArdia(program),
    ...(brew !== null && {
      install: {
        command: 'brew install --cask ardia',
        run: async () => {
          if (!(await isArdiaInstalled())) {
            await install([brew, 'install', '--cask', 'ardia'], tmpdir());
          }
        },
      },
    }),
    name: 'ardia',
    title: 'Ardia',
  };
}

async function checkArdia(program: Program): Promise<Readiness> {
  const found = await program.find();
  if (found === undefined) {
    return (await isArdiaInstalled())
      ? {
          help: 'Ardia is there, but its command is not. Open Ardia, then Settings › Plugins › Command Line, and choose it here again.',
          state: 'off',
        }
      : { help: 'Get it from https://ardia.dev/downloads and open it once.', state: 'missing' };
  }
  const [ardia = 'ardia'] = found;
  const { isOk } = await runProgram([ardia, 'call', 'hello'], {
    cwd: tmpdir(),
    timeoutMs: CHECK_MS,
  });
  return isOk
    ? { state: 'ready' }
    : { help: 'Ardia does not run now. Open it, and choose it here again.', state: 'off' };
}

async function isArdiaInstalled(): Promise<boolean> {
  return (
    process.platform === 'darwin' &&
    Bun.file('/Applications/Ardia.app/Contents/Info.plist').exists()
  );
}

function createCalls(program: Program): Pick<BrowserProvider, 'close' | 'run'> {
  const start = async (session: string): Promise<readonly string[]> => {
    const found = await program.find();
    if (found === undefined) {
      throw new Error('This browser is not installed. The developer sets it up with: udon init');
    }
    return [...found, '--session', session];
  };
  return {
    close: async (session) => {
      await runProgram([...(await start(session)), 'close'], { cwd: tmpdir() });
    },
    run: async (session, steps, signal) => {
      const command = await start(session);
      const folder = await mkdtemp(path.join(tmpdir(), 'udon-browser-'));
      try {
        const pictures: string[] = [];
        const lines = steps.map((step, index) => {
          const picture = path.join(folder, `${index}.png`);
          if (step.do === 'screenshot') {
            pictures.push(picture);
          }
          return writeStep(step, { mark: program.mark, picture });
        });
        const { isOk, output } = await runProgram(
          [...command, '--max-output', MAX_CHARS, 'batch', '--bail'],
          { cwd: folder, input: program.writeSteps(lines), signal },
        );
        if (!isOk) {
          throw new Error(output === '' ? 'The browser gave no answer.' : output);
        }
        return {
          images: await Promise.all(pictures.map(async (one) => readPicture(one))),
          text: output,
        };
      } finally {
        await rm(folder, { force: true, recursive: true });
      }
    },
  };
}

async function readPicture(file: string): Promise<AbilityImage> {
  const bytes = await Bun.file(file).bytes();
  return { data: bytes.toBase64(), mimeType: 'image/png' };
}

async function install(command: readonly string[], cwd: string): Promise<void> {
  const { isOk, output } = await runProgram(command, { cwd, timeoutMs: INSTALL_MS });
  if (!isOk) {
    throw new Error(`This did not install:\n${output}`);
  }
}

/** The program for this system. Its package needs no Node, unlike the usual start of agent-browser. */
function namePackage(): string {
  const system = `${process.platform}-${process.arch}`;
  if (process.platform === 'win32') {
    return `cli-${system}-msvc`;
  }
  return process.platform === 'linux' ? `cli-${system}-gnu` : `cli-${system}`;
}
