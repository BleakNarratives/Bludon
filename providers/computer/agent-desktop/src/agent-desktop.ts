import { tmpdir } from 'node:os';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createTools, pickVariables, runProgram } from '@udon/local-programs';
import type { AbilityAnswer, ComputerProvider, Readiness } from '@udon/provider-api';
import { z } from 'zod';

import { ACTIONS, checkCall, LOOKS } from './actions.ts';

const NAME = 'agent-desktop';
const SPEC = `${NAME}@1.4.1`;
const TIMEOUT_MS = 90_000;
const MAX_CHARS = 24_000;
const ALLOW =
  'macOS does not allow it yet. Open System Settings › Privacy & Security, and turn on your terminal under Accessibility and under Screen & System Audio Recording.';

const pictured = z.object({ data: z.object({ data: z.string() }) });

interface Program {
  readonly command: string;
  readonly env: Readonly<Record<string, string>>;
}

/** Uses the programs of the developer through what they tell a screen reader (Apache-2.0). */
export function createAgentDesktop(home: string): ComputerProvider {
  const tools = createTools(home);
  const find = async (): Promise<Program | undefined> => {
    const system = `${process.platform}-${process.arch}`;
    const own = tools.locate(
      NAME,
      'bin',
      `${NAME}-${system}${process.platform === 'win32' ? '.exe' : ''}`,
    );
    if (await Bun.file(own).exists()) {
      // Its package gives this to the program too. Without Node, Udon does it.
      const helper = tools.locate(NAME, 'bin', `${NAME}-macos-helper-${system}`);
      return { command: own, env: { AGENT_DESKTOP_MACOS_HELPER_PATH: helper } };
    }
    const command = Bun.which(NAME);
    return command === null ? undefined : { command, env: {} };
  };
  return {
    about: 'Clicks and types in your programs, without the mouse. It sees all your windows.',
    actions: ACTIONS,
    check: async () => check(await find()),
    install: { command: tools.describe(SPEC), run: async () => tools.add(SPEC) },
    looks: LOOKS,
    name: NAME,
    run: async (action, input, signal) => {
      checkCall(action, input);
      const program = await find();
      if (program === undefined) {
        throw new Error('agent-desktop is not installed. The developer sets it up with: udon init');
      }
      const text = await call(program, { action, input, signal });
      return action === 'screenshot' ? readPicture(text) : { images: [], text: cut(text) };
    },
    title: 'agent-desktop',
  };
}

async function check(program: Program | undefined): Promise<Readiness> {
  if (program === undefined) {
    return { state: 'missing' };
  }
  const { isOk, output } = await runProgram([program.command, 'permissions'], {
    cwd: tmpdir(),
    env: program.env,
  });
  if (!isOk) {
    return { help: cut(output), state: 'off' };
  }
  return output.includes('"denied"')
    ? { help: process.platform === 'darwin' ? ALLOW : cut(output), state: 'off' }
    : { state: 'ready' };
}

interface Call {
  readonly action: string;
  readonly input: Readonly<Record<string, unknown>>;
  readonly signal: AbortSignal | undefined;
}

/**
 * Over MCP and not as words of a command, so no text of an agent can be an option, and no other
 * program sees it in the list of processes.
 */
async function call({ command, env }: Program, { action, input, signal }: Call): Promise<string> {
  const client = new Client({ name: 'udon', version: '0.0.0' });
  const transport = new StdioClientTransport({
    args: ['mcp'],
    command,
    cwd: tmpdir(),
    env: { ...pickVariables(), ...env },
    stderr: 'ignore',
  });
  try {
    await client.connect(transport);
    const answer = await client.callTool(
      { arguments: input, name: `desktop_${action}` },
      undefined,
      { timeout: TIMEOUT_MS, ...(signal && { signal }) },
    );
    const text = Array.isArray(answer.content) ? readText(answer.content) : '';
    if (answer.isError === true) {
      throw new TypeError(cut(text));
    }
    return text;
  } finally {
    await client.close();
  }
}

function readText(content: readonly unknown[]): string {
  return content
    .map((one) =>
      typeof one === 'object' && one !== null && 'text' in one ? String(one.text) : '',
    )
    .join('\n');
}

/** The program answers with the picture in its text. */
function readPicture(text: string): AbilityAnswer {
  const { data } = pictured.parse(JSON.parse(text));
  return { images: [{ data: data.data, mimeType: 'image/png' }], text: '' };
}

function cut(text: string): string {
  return text.length > MAX_CHARS
    ? `${text.slice(0, MAX_CHARS)}\n[…] Use find, or a snapshot of one "root", for less.`
    : text;
}
