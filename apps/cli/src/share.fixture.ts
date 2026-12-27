import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { z } from 'zod';

import type { Desk } from './desk.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

export const ENTER = '\r';
export const SIGNATURE = 'An agent that uses this screen wrote this';
/** Stands above a message of the agent, with the name of its program. */
export const AUTHOR = 'painter  an agent at your screen';
const UDON = Bun.fileURLToPath(new URL('main.ts', import.meta.url));
const answer = z.object({
  content: z.array(z.object({ text: z.string() })),
  isError: z.boolean().optional(),
});

export interface Agent extends AsyncDisposable {
  /** Gives the text of the answer, also when it is an error. */
  readonly call: (name: string, args?: Record<string, unknown>) => Promise<string>;
}

/** Another agent of the developer, with the screen of Udon as its tools. */
export async function startAgent(desk: Desk, env: Record<string, string> = {}): Promise<Agent> {
  const client = new Client({ name: 'painter', version: '1' });
  await client.connect(
    new StdioClientTransport({
      args: [UDON, 'screen'],
      command: process.execPath,
      env: {
        PATH: Bun.env['PATH'] ?? '',
        TMPDIR: Bun.env['TMPDIR'] ?? '',
        UDON_HOME: desk.home,
        ...env,
      },
    }),
  );
  return {
    call: async (name, args = {}) => {
      const { content } = answer.parse(await client.callTool({ arguments: args, name }));
      return content.map(({ text }) => text).join('\n');
    },
    [Symbol.asyncDispose]: async () => client.close(),
  };
}

/** The number of the only screen in the list. */
export async function findScreen(agent: Agent): Promise<number> {
  return Number(/^\d+/u.exec(await agent.call('list_screens'))?.[0]);
}

/** The place of the first letter. */
export function findText(shown: string, text: string): { column: number; row: number } {
  const lines = shown.split('\n');
  const row = lines.findIndex((line) => line.includes(text));
  return { column: (lines[row]?.indexOf(text) ?? 0) + 1, row };
}

export async function share(screen: UdonScreen): Promise<void> {
  await screen.waitFor('What should we make?');
  await screen.press(`/share${ENTER}`);
  await screen.waitFor('Share this screen with your agents?');
  await screen.press(ENTER);
  await screen.waitFor('◌ shared');
}
