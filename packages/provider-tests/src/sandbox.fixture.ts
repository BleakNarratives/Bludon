import { expect, test } from 'bun:test';

import type { CommandRequest, Sandbox, SandboxProvider } from '@udon/provider-api';

interface Finished {
  readonly exitCode: number;
  readonly output: string;
}

/** What every sandbox provider must do. A provider calls this in its own test file. */
export function testSandboxProvider(provider: SandboxProvider): void {
  testCommands(provider);
  testStops(provider);
  testFiles(provider);
  testLife(provider);
}

function testCommands(provider: SandboxProvider): void {
  test('gives the output and the exit code', async () => {
    await using box = await open(provider);

    const { exitCode, output } = await run(box.sandbox, 'echo out; echo err >&2; exit 3');

    expect(exitCode).toBe(3);
    expect(output).toContain('out\n');
    expect(output).toContain('err\n');
  });

  test('gives all of a large output', async () => {
    await using box = await open(provider);

    const { output } = await run(box.sandbox, 'yes | head -c 5000000');

    expect(output).toHaveLength(5_000_000);
  });

  test('gives the output while the command still runs', async () => {
    await using box = await open(provider);
    const first = Promise.withResolvers<number>();

    await run(box.sandbox, 'echo now; sleep 3', {
      onOutput: () => {
        first.resolve(performance.now());
      },
    });
    const end = performance.now();

    // The start takes longer on a busy computer. The time from the output to the end does not.
    expect(end - (await first.promise)).toBeGreaterThan(1000);
  });

  test('gives the command its own variables and none of the developer', async () => {
    await using box = await open(provider);
    Bun.env['UDON_TEST_PRIVATE'] = 'private';

    const { output } = await run(box.sandbox, 'echo "$GIVEN,$UDON_TEST_PRIVATE,"; ls / >&2', {
      env: { GIVEN: 'given' },
    });

    expect(output).toContain('given,,\n');
    expect(output).toContain('usr\n');
  });

  test('does not wait for a process that the command leaves in the background', async () => {
    await using box = await open(provider);
    const start = performance.now();

    await run(box.sandbox, '(sleep 1; echo late; touch alive; sleep 20) & echo started');

    expect(performance.now() - start).toBeLessThan(5000);
    await run(box.sandbox, 'sleep 2');
    await expect(box.sandbox.readFile('alive')).resolves.toBeDefined();
  });
}

function testStops(provider: SandboxProvider): void {
  test('stops the command and its children at the time limit', async () => {
    await using box = await open(provider);

    await expect(
      // A busy engine needs a moment to stop it.
      run(box.sandbox, '(sleep 3; touch late) & sleep 20', { timeoutSeconds: 0.5 }),
    ).rejects.toThrow('timeout:0.5');

    await Bun.sleep(3500);
    await expect(box.sandbox.readFile('late')).resolves.toBeUndefined();
  });

  test('stops the command when the developer aborts', async () => {
    await using box = await open(provider);

    await expect(
      run(box.sandbox, 'sleep 20', { signal: AbortSignal.timeout(300) }),
    ).rejects.toThrow('aborted');
  });

  test('never starts a command whose handle cannot be saved', async () => {
    await using box = await open(provider);

    await expect(
      run(box.sandbox, 'touch started', {
        onReady: () => {
          throw new Error('The disk is full.');
        },
      }),
    ).rejects.toThrow('The disk is full.');

    await Bun.sleep(500);
    await expect(box.sandbox.readFile('started')).resolves.toBeUndefined();
  });

  test('stops a command through a sandbox that was found again', async () => {
    await using box = await open(provider);
    const ready = Promise.withResolvers<string>();
    const running = run(box.sandbox, 'sleep 20', { onReady: ready.resolve });
    const handle = await ready.promise;
    const found = await provider.reopen(box.sandbox.id);

    await expect(found?.stop(handle)).resolves.toBe(true);
    const { exitCode } = await running;
    expect(exitCode).not.toBe(0);
    await expect(found?.stop(handle)).resolves.toBe(false);
  });

  test('never starts a command that was stopped right after its handle was saved', async () => {
    await using box = await open(provider);
    const stops: boolean[] = [];

    const { exitCode } = await run(box.sandbox, 'touch started', {
      onReady: async (handle) => {
        stops.push(await box.sandbox.stop(handle));
      },
    });

    expect(stops).toStrictEqual([true]);
    expect(exitCode).not.toBe(0);
    await expect(box.sandbox.readFile('started')).resolves.toBeUndefined();
  });

  test('finds what an ended command left in the background', async () => {
    await using box = await open(provider);
    const handles: string[] = [];
    const onReady = (handle: string): void => {
      handles.push(handle);
    };
    await run(box.sandbox, 'true', { onReady });
    await run(box.sandbox, 'sleep 20 >/dev/null 2>&1 &', { onReady });
    const server = handles.slice(1);

    await expect(box.sandbox.findRunning(handles)).resolves.toStrictEqual(server);
    await Promise.all(server.map(async (handle) => box.sandbox.stop(handle)));
    await expect(box.sandbox.findRunning(handles)).resolves.toBeEmpty();
  });
}

function testFiles(provider: SandboxProvider): void {
  test('keeps each byte of a file, in new folders too', async () => {
    await using box = await open(provider);
    const content = Uint8Array.from(Array.from({ length: 256 }).keys());

    await box.sandbox.writeFile('new/folder/ü file.bin', content);

    await expect(box.sandbox.readFile('new/folder/ü file.bin')).resolves.toStrictEqual(content);
    const { output } = await run(box.sandbox, 'wc -c < "new/folder/ü file.bin"');
    expect(output.trim()).toBe('256');
  });

  test('replaces a file and reads what a command wrote', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('note', Buffer.from('a long first text'));
    await box.sandbox.writeFile('note', Buffer.from('short'));

    await run(box.sandbox, 'cat note > copy');

    await expect(readText(box.sandbox, `${box.sandbox.folder}/copy`)).resolves.toBe('short');
  });

  test('says when a file does not exist', async () => {
    await using box = await open(provider);

    await expect(box.sandbox.readFile('missing/file')).resolves.toBeUndefined();
  });
}

function testLife(provider: SandboxProvider): void {
  test('starts with an empty folder that no other sandbox shares', async () => {
    await using first = await open(provider);
    await using second = await open(provider);

    await first.sandbox.writeFile('mine', Buffer.from('mine'));

    const { output } = await run(second.sandbox, 'ls -A');
    expect(output).toBe('');
  });

  test('finds a sandbox again with its files', async () => {
    await using box = await open(provider);
    await box.sandbox.writeFile('note', Buffer.from('kept'));

    const found = await provider.reopen(box.sandbox.id);

    expect(found?.folder).toBe(box.sandbox.folder);
    await expect(readText(found, 'note')).resolves.toBe('kept');
  });

  test('cannot find a sandbox after it was destroyed', async () => {
    await using box = await open(provider);

    await box.sandbox.destroy();

    await expect(provider.reopen(box.sandbox.id)).resolves.toBeUndefined();
    await expect(box.sandbox.destroy()).resolves.toBeUndefined();
  });
}

async function open(
  provider: SandboxProvider,
): Promise<AsyncDisposable & { readonly sandbox: Sandbox }> {
  const sandbox = await provider.create();
  return { [Symbol.asyncDispose]: sandbox.destroy, sandbox };
}

async function readText(sandbox: Sandbox | undefined, path: string): Promise<string | undefined> {
  const content = await sandbox?.readFile(path);
  return content === undefined ? undefined : Buffer.from(content).toString();
}

async function run(
  sandbox: Sandbox,
  command: string,
  options: Partial<CommandRequest> = {},
): Promise<Finished> {
  const chunks: Buffer[] = [];
  const exitCode = await sandbox.run({
    command,
    cwd: sandbox.folder,
    env: {},
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // Most tests do not need the handle.
    },
    ...options,
  });
  return { exitCode, output: Buffer.concat(chunks).toString() };
}
