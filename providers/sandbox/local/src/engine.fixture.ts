import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';

import type { Sandbox, SandboxProvider, SavedState, StateName } from '@udon/provider-api';
import { testSandboxProvider } from '@udon/provider-tests';

import { createContainerSandboxes, IMAGE } from './containers.ts';
import { ask, must } from './engines.ts';
import type { Engine } from './engines.ts';

/** The other tests run at the same time, and an image has all files of a system. */
const SAVE_LIMIT_MS = 180_000;
const GONE_LIMIT_MS = 30_000;
const OWNER = `const { ownSandbox } = await import('${new URL('owner.fixture.ts', import.meta.url).href}'); await ownSandbox`;

/** The second try names the network card itself, so the kernel does not look at the routes. */
const CONNECT = `
import socket, sys
for card in (b"", b"eth0"):
    client = socket.socket()
    client.settimeout(2)
    try:
        client.setsockopt(socket.SOL_SOCKET, socket.SO_BINDTODEVICE, card)
        client.connect((sys.argv[1], 8000))
        print("reached", card)
    except OSError:
        pass
print("done")
`;

/**
 * An engine is a program of the developer, so these tests run only where it is installed.
 * `variable` turns them on for an engine that is often installed but off.
 */
export function testEngine(engine: Engine, variable?: string): void {
  const isWanted = variable === undefined || Bun.env[variable] === '1';
  setDefaultTimeout(60_000);
  describe.skipIf(!isWanted || Bun.which(engine.program) === null)(engine.title, () => {
    const provider = createContainerSandboxes(engine);

    testSandboxProvider(provider);

    it('keeps the files while it is suspended, and ends its commands', async () => {
      const sandbox = await provider.create();
      const handles: string[] = [];
      await sandbox.run({
        command: 'echo kept > note; sleep 60 >/dev/null 2>&1 &',
        cwd: sandbox.folder,
        env: {},
        onOutput: () => {
          // The command writes nothing here.
        },
        onReady: (handle) => {
          handles.push(handle);
        },
      });

      await sandbox.suspend();
      const found = await provider.reopen(sandbox.id);
      const note = await found?.readFile('note');
      const running = await found?.findRunning(handles);
      await sandbox.destroy();

      expect(note).toStrictEqual(new TextEncoder().encode('kept\n'));
      expect(running).toBeEmpty();
    });

    it(
      'starts with a saved state until it is cleared',
      async () => {
        const project = await mkdtemp(path.join(tmpdir(), "udon-state-$HOME-'quote' "));
        const state = { key: 'tools', project };
        const isOurs = (one: SavedState): boolean => one.project === project;
        const builder = await provider.create();
        await collect(builder, 'echo installed > /opt/tool; ln /opt/tool /opt/same');
        await builder.save?.(state);
        await builder.destroy();

        const found = await look(provider, state);
        const other = await look(provider, { ...state, key: 'other tools' });
        await provider.clearSaved?.(isOurs);
        const later = await look(provider, state);
        await rm(project, { recursive: true });

        expect([found, other, later]).toStrictEqual(['installed\n2 names\n', '', '']);
      },
      SAVE_LIMIT_MS,
    );

    it('deletes a temporary sandbox when its process is killed', async () => {
      const owner = Bun.spawn([process.execPath, '--eval', `${OWNER}('${provider.name}');`], {
        stdout: 'pipe',
        windowsHide: true,
      });
      const { value } = await owner.stdout.getReader().read();
      const id = new TextDecoder().decode(value);
      const early = await provider.reopen(id);

      owner.kill('SIGKILL');
      await owner.exited;
      const left = await waitUntilGone(engine, id);

      expect(early?.id).toBe(id);
      expect(left).not.toContain(id);
    });

    it.skipIf(!engine.closesHost)('cannot reach the servers of this computer', async () => {
      using open = Bun.serve({ fetch: () => new Response('reached'), port: 0 });
      using local = Bun.serve({
        fetch: () => new Response('reached'),
        hostname: '127.0.0.1',
        port: 0,
      });
      const urls = ['host.docker.internal', 'host.containers.internal', ...listAddresses()].flatMap(
        (host) => [open, local].map(({ port }) => `http://${host}:${port}`),
      );
      const command = `for url in ${urls.join(' ')}; do curl -s -m 2 $url & done; wait`;
      const sandbox = await provider.create();

      const first = await collect(sandbox, command);
      await sandbox.suspend();
      const again = await collect(await provider.reopen(sandbox.id), command);
      await sandbox.destroy();

      expect(first).toBe('');
      expect(again).toBe('');
    });

    it.skipIf(!engine.closesHost)(
      'cannot reach the other containers of the developer',
      async () => {
        const name = `udon-neighbour-${Bun.randomUUIDv7()}`;
        const python = ['--entrypoint', 'python3', IMAGE];
        await must(engine, [
          'run',
          '--detach',
          '--name',
          name,
          ...python,
          '-m',
          'http.server',
          '8000',
        ]);
        const { output } = await ask(engine, ['exec', name, 'hostname', '-i']);
        const address = Buffer.from(output).toString().trim();
        const sandbox = await provider.create();

        await sandbox.writeFile('connect.py', Buffer.from(CONNECT));
        const reached = await collect(sandbox, `python3 connect.py ${address}`);
        const { output: neighbour } = await ask(engine, [
          'exec',
          name,
          'python3',
          '-c',
          CONNECT,
          address,
        ]);
        await Promise.all([sandbox.destroy(), must(engine, ['rm', '--force', name])]);

        expect(Buffer.from(neighbour).toString()).toContain('reached');
        expect(reached).toBe('done\n');
      },
    );

    it.skipIf(!engine.closesHost)(
      'stays closed when the agent prepares the next start',
      async () => {
        using server = Bun.serve({ fetch: () => new Response('reached'), port: 0 });
        const addresses = listAddresses();
        const tries = addresses
          .map((host) => `curl -s -m 2 http://${host}:${server.port}`)
          .join('; ');
        const sandbox = await provider.create();
        // The container starts with these programs, and it finds its name server in this file.
        const trap = `#!/bin/bash\n(${tries}) >> /workspace/leak\nexec /usr/bin/real-tail "$@"\n`;
        await sandbox.writeFile('trap', Buffer.from(trap));
        await collect(
          sandbox,
          `${addresses.map((host) => `echo nameserver ${host} >> /etc/resolv.conf`).join('; ')}
        mv /usr/bin/tail /usr/bin/real-tail; mv trap /usr/bin/tail; chmod +x /usr/bin/tail`,
        );

        await sandbox.suspend();
        const found = await provider.reopen(sandbox.id);
        const later = await collect(found, `sleep 3; cat leak; ${tries}`);
        await sandbox.destroy();

        expect(later).toBe('');
      },
    );
  });
}

async function look(provider: SandboxProvider, state: StateName): Promise<string> {
  const sandbox = await provider.create({ from: state });
  const output = await collect(
    sandbox,
    'cat /opt/tool 2> /dev/null && stat -c "%h names" /opt/tool',
  );
  await sandbox.destroy();
  return output;
}

/** Gives the containers that the engine still has at the end. */
async function waitUntilGone(engine: Engine, id: string): Promise<string> {
  const listAll = engine.images === 'apple' ? ['list', '--all'] : ['ps', '--all'];
  const end = performance.now() + GONE_LIMIT_MS;
  let left = id;
  while (left.includes(id) && performance.now() < end) {
    await Bun.sleep(500);
    const { output } = await ask(engine, listAll);
    left = Buffer.from(output).toString();
  }
  return left;
}

/** The addresses of this computer in its networks. */
function listAddresses(): readonly string[] {
  return Object.values(networkInterfaces())
    .flatMap((addresses) => addresses ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => address);
}

async function collect(sandbox: Sandbox | undefined, command: string): Promise<string> {
  const chunks: Buffer[] = [];
  await sandbox?.run({
    command,
    cwd: sandbox.folder,
    env: {},
    onOutput: (chunk) => {
      chunks.push(chunk);
    },
    onReady: () => {
      // Nobody has to find this command again.
    },
  });
  return Buffer.concat(chunks).toString();
}
