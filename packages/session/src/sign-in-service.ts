import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

import { mcpNamespace } from '@earendil-works/pi-mcp';
import {
  completeMcpSignIn,
  listenForLoopbackSignIn,
  OAuthRegistrationError,
  startMcpSignIn,
  waitForLoopbackSignIn,
} from '@earendil-works/pi-mcp/oauth';
import type { McpOAuthServerStore, McpOAuthState } from '@earendil-works/pi-mcp/oauth';
import { z } from 'zod';

import { openPiHome } from './runtime.ts';

const FILE = 'mcp-auth.json';
const OWNER_ONLY = 0o600;
const UNAUTHORIZED = 401;
const HELLO_MS = 15_000;
const HELLO = {
  id: 1,
  jsonrpc: '2.0',
  method: 'initialize',
  params: {
    capabilities: {},
    clientInfo: { name: 'udon', version: '1' },
    protocolVersion: '2025-06-18',
  },
};

export interface ServiceSignIn {
  readonly home: string;
  readonly name: string;
  readonly url: string;
  /** Shows the page of the service. */
  readonly onPage: (url: string) => void;
  /** For a browser on another computer: the developer brings the address where it ended. */
  readonly askAddress: (signal: AbortSignal) => Promise<string>;
}

/** Says if the service wants to know who asks. Rejects when nobody answers at the address. */
export async function needsSignIn(url: string): Promise<boolean> {
  const { status } = await fetch(url, {
    body: JSON.stringify(HELLO),
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json',
    },
    method: 'POST',
    signal: AbortSignal.timeout(HELLO_MS),
  });
  return status === UNAUTHORIZED;
}

/** Signs in with the browser. Pi reads the login from its own file, and renews it there. */
export async function signInService(options: ServiceSignIn): Promise<void> {
  const { askAddress, home, name, onPage, url } = options;
  const base = { serverUrl: url, settings: {}, store: createStore(home, name, url) };
  const { callback, redirectUrl } = await listenForLoopbackSignIn(base);
  try {
    const request = { ...base, clientName: 'Udon', redirectUrl };
    const authorization = await startMcpSignIn(request);
    if (authorization.kind === 'authorized') {
      return;
    }
    onPage(authorization.authorizationUrl);
    const response = await waitForLoopbackSignIn({
      authorization,
      callback,
      promptForRedirectUrl: askAddress,
    });
    await completeMcpSignIn({ ...request, authorization, response });
  } catch (error) {
    throw error instanceof OAuthRegistrationError
      ? new Error(
          `${name} lets only programs sign in that it knows already, and Udon is not one of them.`,
          { cause: error },
        )
      : error;
  } finally {
    await callback.close();
  }
}

/** Forgets the login of a service. */
export async function signOutService(home: string, name: string, url: string): Promise<void> {
  await change(home, (states) => {
    Reflect.deleteProperty(states, nameLogin(name, url));
  });
}

/** Without a login, the service can still work, because not each one needs it. */
export async function hasLogin(home: string, name: string, url: string): Promise<boolean> {
  const states = await read(home);
  return states[nameLogin(name, url)]?.tokens !== undefined;
}

/** Pi writes this file too, and it knows what stands in it. */
const saved = z.record(z.string(), z.custom<McpOAuthState>().optional());
type States = z.infer<typeof saved>;

function createStore(home: string, name: string, url: string): McpOAuthServerStore {
  const key = nameLogin(name, url);
  return {
    load: async () => {
      const states = await read(home);
      return states[key];
    },
    save: async (state) =>
      change(home, (states) => {
        states[key] = state;
      }),
    // Only the developer signs in, and only once at the same moment.
    withRefreshLock: async (work) => work(),
  };
}

/** The same name as in Pi, because its MCP client reads the file. */
function nameLogin(name: string, url: string): string {
  return `${mcpNamespace(name)}|${new URL(url).href}`;
}

async function read(home: string): Promise<States> {
  const file = Bun.file(path.join(home, 'pi', FILE));
  return saved.parse((await file.exists()) ? await file.json() : {});
}

async function change(home: string, edit: (states: States) => void): Promise<void> {
  const folder = await openPiHome(home);
  await mkdir(folder, { recursive: true });
  const states = await read(home);
  edit(states);
  const next = path.join(folder, `${FILE}.${Bun.randomUUIDv7()}`);
  await Bun.write(next, `${JSON.stringify(states)}\n`, { mode: OWNER_ONLY });
  await rename(next, path.join(folder, FILE));
}
