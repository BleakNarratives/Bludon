import { describe, expect, it, setDefaultTimeout, test } from 'bun:test';
import { connect } from 'node:net';

import type { Sandbox, SandboxProvider } from '@udon/provider-api';

import { testSandboxProvider } from './sandbox.fixture.ts';

const LIMIT_MS = 180_000;
/** Bytes that are no text. */
const PAGE = Uint8Array.from(Array.from({ length: 256 }).keys());
/** Sends back what it gets, as a database does, and speaks first. */
const TALK = `
import socket
server = socket.create_server(("127.0.0.1", 8124))
while True:
    client, _ = server.accept()
    client.sendall(b"hello ")
    while data := client.recv(65536):
        client.sendall(data)
    client.close()
`;

/** The tests run only with a key, because a machine at a company costs money. */
export interface CloudTest {
  readonly create: (home: string) => SandboxProvider;
  /** Gives a folder with the key of the account, or an empty text when there is none. */
  readonly findKeyHome: () => string;
}

/** What a provider with machines at a company must do. It calls this in its own test file. */
export function testCloudProvider(title: string, { create, findKeyHome }: CloudTest): void {
  const keyHome = findKeyHome();
  setDefaultTimeout(LIMIT_MS);
  describe.skipIf(keyHome === '')(title, () => {
    const cloud = create(keyHome);
    // A test that breaks must not leave a machine that runs for ever.
    const provider: SandboxProvider = {
      ...cloud,
      create: async (wanted) => cloud.create({ ...wanted, isTemporary: true }),
    };
    testSandboxProvider(provider);
    testSleep(cloud);
    testForward(provider);
  });

  describe(`${title} without a key`, () => {
    const provider = create('/no/such/folder');

    it('says how to give one', async () => {
      await expect(provider.check?.()).resolves.toStrictEqual({ state: 'unconnected' });
      await expect(provider.create()).rejects.toThrow(`udon login ${provider.name}`);
    });

    it('refuses an empty one', async () => {
      await expect(provider.account?.connect(' ')).rejects.toThrow('The key is empty.');
    });
  });
}

/** These machines are not temporary, because nobody lets such a one sleep. */
function testSleep(provider: SandboxProvider): void {
  test('wakes a sandbox with its files', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('note', PAGE);

    await box.sandbox.suspend();
    const found = await provider.reopen(box.sandbox.id);

    await expect(found?.readFile('note')).resolves.toStrictEqual(PAGE);
  });

  test('wakes a sandbox with a command', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('note', Buffer.from('kept'));

    await box.sandbox.suspend();
    const output = await run(box.sandbox, 'cat note');

    expect(output).toBe('kept');
  });
}

function testForward(provider: SandboxProvider): void {
  test('opens a web server on this computer', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('page', PAGE);
    await run(box.sandbox, 'python3 -m http.server 8123 >/dev/null 2>&1 & sleep 2');

    await using opened = await box.sandbox.forward?.(8123);
    const answers = await Promise.all(
      Array.from({ length: 3 }, async () => fetch(`http://localhost:${opened?.port}/page`)),
    );
    const pages = await Promise.all(answers.map(async (answer) => answer.bytes()));

    expect(pages).toStrictEqual([PAGE, PAGE, PAGE]);
  });

  test('opens a server that is no web server', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('talk.py', Buffer.from(TALK));
    await run(box.sandbox, 'python3 talk.py >/dev/null 2>&1 & sleep 2');

    await using opened = await box.sandbox.forward?.(8124);
    const answer = await talk(opened?.port);

    expect(answer).toStrictEqual(Buffer.concat([Buffer.from('hello '), PAGE]));
  });
}

/** Sends its bytes only after the server spoke, and gives all that the server said. */
async function talk(port = 0): Promise<Buffer> {
  const socket = connect({ allowHalfOpen: true, host: '127.0.0.1', port });
  const chunks: Buffer[] = [];
  const answer: AsyncIterable<Buffer> = socket;
  for await (const chunk of answer) {
    if (chunks.length === 0) {
      socket.end(PAGE);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function open(
  provider: SandboxProvider,
): Promise<AsyncDisposable & { readonly sandbox: Sandbox }> {
  const sandbox = await provider.create();
  return { [Symbol.asyncDispose]: sandbox.destroy, sandbox };
}

async function run(sandbox: Sandbox, command: string): Promise<string> {
  const chunks: Buffer[] = [];
  await sandbox.run({
    command,
    cwd: sandbox.folder,
    env: {},
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // Nobody looks for it again.
    },
  });
  return Buffer.concat(chunks).toString();
}
