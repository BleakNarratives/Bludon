import type { BrowserProvider } from '@udon/provider-api';

import type { Engine } from './agent-browser.ts';
import { createCalls } from './calls.ts';
import type { Target } from './calls.ts';
import { createKeyFile } from './key-file.ts';
import { callService } from './service-call.ts';
import type { Service } from './service-call.ts';
import { createSteelBrowser, isSteelBrowserLive, releaseSteelBrowser } from './steel.ts';
import type { SteelBrowser } from './steel.ts';

/** A hosted browser costs money while it is open, so it ends when nobody uses it for so long. */
const IDLE_MS = 600_000;
const IDLE = { AGENT_BROWSER_IDLE_TIMEOUT_MS: String(IDLE_MS) };

type Calls = Pick<BrowserProvider, 'close' | 'run'>;

interface Hosted extends Service {
  readonly name: string;
  readonly about: string;
  /** A call that is free and needs a good key. */
  readonly testPath: string;
  readonly createCalls: (engine: Engine, readKey: () => Promise<string>) => Calls;
}

const STEEL: Service = {
  address: 'https://api.steel.dev/v1',
  keyHeader: 'steel-api-key',
  title: 'Steel',
};
const SERVICES: readonly Hosted[] = [
  {
    about: 'A clean Chrome at Browserbase. They see and record each page, and bill the time.',
    address: 'https://api.browserbase.com/v1',
    createCalls: createKnownCalls('browserbase', 'BROWSERBASE_API_KEY'),
    keyHeader: 'x-bb-api-key',
    name: 'browserbase',
    testPath: '/projects',
    title: 'Browserbase',
  },
  {
    about: 'A clean Chrome at Browser Use. They see each page, and bill the time.',
    address: 'https://api.browser-use.com/api/v4',
    createCalls: createKnownCalls('browser-use', 'BROWSER_USE_API_KEY'),
    keyHeader: 'x-browser-use-api-key',
    name: 'browser-use',
    testPath: '/browsers',
    title: 'Browser Use',
  },
  {
    ...STEEL,
    about: 'A clean Chrome at Steel. They see and record each page, and bill the time.',
    createCalls: createSteelCalls,
    name: 'steel',
    testPath: '/sessions?limit=1',
  },
];

/** Clean browsers on the computers of a service. The program of agent-browser drives them all. */
export function createHosted(home: string, engine: Engine): readonly BrowserProvider[] {
  return SERVICES.map((service) => createOne(service, home, engine));
}

function createOne(service: Hosted, home: string, engine: Engine): BrowserProvider {
  const { about, name, title } = service;
  const key = createKeyFile(home, name);
  return {
    ...service.createCalls(engine, key.read),
    about,
    account: {
      connect: async (text) => {
        const wanted = text.trim();
        if (wanted === '') {
          throw new Error('The key is empty.');
        }
        await callService(service, wanted, { path: service.testPath });
        await key.write(wanted);
      },
      disconnect: key.remove,
    },
    check: async () => {
      if ((await engine.find()) === undefined) {
        return { state: 'missing' };
      }
      return (await key.exists())
        ? { state: 'ready' }
        : { help: `Choose ${title} again and give your key.`, state: 'unconnected' };
    },
    install: engine.install,
    isHosted: true,
    name,
    title,
  };
}

/** The program opens and ends these by itself, also when Udon is gone. */
function createKnownCalls(provider: string, variable: string): Hosted['createCalls'] {
  return (engine, readKey) => {
    const connect = async (): Promise<Calls> => {
      const key = await readKey();
      const env = { ...IDLE, AGENT_BROWSER_PROVIDER: provider, [variable]: key };
      return createCalls(engine, { env, secrets: [key] });
    };
    return {
      close: async (session) => {
        const calls = await connect();
        await calls.close(session);
      },
      run: async (session, steps, signal) => {
        const calls = await connect();
        return calls.run(session, steps, signal);
      },
    };
  };
}

interface Open {
  readonly browser: SteelBrowser;
  readonly key: string;
}

/** The program does not know Steel, so Udon opens and ends the browser. */
function createSteelCalls(engine: Engine, readKey: () => Promise<string>): Calls {
  const open = new Map<string, Open>();
  const close = async (session: string): Promise<void> => {
    const known = open.get(session);
    if (known === undefined) {
      return;
    }
    // The bill ends also when the program has a problem.
    await Promise.allSettled([createCalls(engine, aim(known)).close(session)]);
    await releaseSteelBrowser(STEEL, known.key, known.browser);
    open.delete(session);
  };
  const find = async (session: string): Promise<Open> => {
    const known = open.get(session);
    if (known !== undefined) {
      if (await isSteelBrowserLive(STEEL, known.key, known.browser)) {
        return known;
      }
      // The program keeps the first address of a session until it closes.
      await close(session);
    }
    const key = await readKey();
    const opened = { browser: await createSteelBrowser(STEEL, key, IDLE_MS), key };
    open.set(session, opened);
    return opened;
  };
  return {
    close,
    run: async (session, steps, signal) => {
      if ((await engine.find()) === undefined) {
        throw new Error('This browser is not installed. The developer sets it up with: udon init');
      }
      return createCalls(engine, aim(await find(session))).run(session, steps, signal);
    },
  };
}

function aim({ browser: { url }, key }: Open): Target {
  return { env: { ...IDLE, AGENT_BROWSER_CDP: url }, secrets: [url, key] };
}
