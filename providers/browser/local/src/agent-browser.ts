import { createTools, install } from '@udon/local-programs';
import type { BrowserProvider } from '@udon/provider-api';

import { createCalls } from './calls.ts';
import type { Program } from './calls.ts';

const SPEC = 'agent-browser@0.45.1';

/** The program that drives a clean browser: one on this computer, or a hosted one. */
export interface Engine extends Program {
  /** Installs the program without a browser. */
  readonly install: { readonly command: string; readonly run: () => Promise<void> };
}

export function createEngine(home: string): Engine {
  const tools = createTools(home);
  return {
    find: async () => {
      const name = `agent-browser${process.platform === 'win32' ? '.exe' : ''}`;
      const file = tools.locate('@agent-browser', namePackage(), 'bin', name);
      const found = (await Bun.file(file).exists()) ? file : Bun.which('agent-browser');
      return found === null ? undefined : [found];
    },
    install: { command: tools.describe(SPEC), run: async () => tools.add(SPEC) },
    mark: [],
    writeSteps: (steps) => JSON.stringify(steps),
  };
}

/** A Chrome of its own that knows no login of the developer. Nobody sees its window. */
export function createAgentBrowser(home: string, engine: Engine): BrowserProvider {
  return {
    ...createCalls(engine),
    about: 'A clean Chrome without your logins. It works out of sight.',
    check: async () => ({ state: (await engine.find()) === undefined ? 'missing' : 'ready' }),
    install: {
      command: `${engine.install.command}\nagent-browser install`,
      run: async () => {
        await engine.install.run();
        const found = await engine.find();
        await install([...(found ?? ['agent-browser']), 'install'], createTools(home).folder);
      },
    },
    name: 'agent-browser',
    title: 'agent-browser',
  };
}

/** The program for this system. Its package needs no Node, unlike the usual start of agent-browser. */
function namePackage(): string {
  const system = `${process.platform}-${process.arch}`;
  if (process.platform === 'win32') {
    return `cli-${system}-msvc`;
  }
  return process.platform === 'linux' ? `cli-${system}-gnu` : `cli-${system}`;
}
