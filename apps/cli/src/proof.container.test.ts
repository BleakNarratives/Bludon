import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { removeSandboxes } from './containers.fixture.ts';
import { createProofDesk } from './proof.fixture.ts';
import type { ProofDesk } from './proof.fixture.ts';

// A container starts slowly while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const status = z.record(z.string(), z.string());
const NOT_FOUND = 422;
const PROVE = ['proof', '--sandbox', 'local:docker'] as const;
const hasPrograms = Bun.which('docker') !== null && Bun.which('gh') !== null;

describe.skipIf(!hasPrograms)('the proof of a commit', () => {
  it('goes to GitHub only for what passed with the files of the commit', async () => {
    const good = 'grep committed app.txt && test ! -e more.txt';
    const desk = await createProofDesk(
      [
        'proof:',
        '  checks:',
        `    good: ${good}`,
        '    bad: echo all is fine; exit 3',
        `    partly: 'echo " 40 pass"; echo " 3 skip"; exit 0'`,
      ].join('\n'),
    );
    await desk.file('app.txt').write('committed');
    const commit = await desk.commit();
    await desk.file('app.txt').write('changed');
    await desk.file('more.txt').write('new');
    using host = await openHost(desk);

    const { exitCode, shown } = await desk.tell([...PROVE, '--publish'], '');
    await removeSandboxes(desk);

    expect(exitCode).toBe(1);
    expect(shown).toMatch(/without a commit are not in it[^]*✗ bad failed[^]*3 tests did not run/u);
    expect(host.statuses).toStrictEqual([
      {
        context: 'udon/good',
        description: `base:${await desk.git('rev-parse', 'main')} command:${digest(good)}`,
        place: `/repos/team/project/statuses/${commit}`,
        state: 'success',
      },
    ]);
    // The branch is not there yet, so no workflow starts before the statuses are.
    await expect(
      desk.gitThere(
        'for-each-ref',
        '--format=%(refname) %(objectname)',
        'refs/heads/work',
        'refs/udon',
      ),
    ).resolves.toBe(`refs/udon/proof ${commit}`);
  });

  it('runs a check again only for another commit', async () => {
    const desk = await createProofDesk('proof: { checks: { good: echo it runs } }');

    const first = await desk.tell(PROVE, '');
    const second = await desk.tell(PROVE, '');
    await desk.file('app.txt').write('new');
    await desk.commit();
    const third = await desk.tell(PROVE, '');
    await removeSandboxes(desk);

    expect([first, second, third].map(({ exitCode }) => exitCode)).toStrictEqual([0, 0, 0]);
    expect(first.shown).toContain('\nit runs\n');
    expect(second.shown).not.toContain('\nit runs\n');
    expect(second.shown).toContain('good passed before');
    expect(third.shown).toContain('\nit runs\n');
  });
});

interface Host extends Disposable {
  readonly statuses: readonly object[];
}

/** Answers the real `gh` as GitHub does, for a commit that it does not have yet. */
async function openHost({ repo }: ProofDesk): Promise<Host> {
  const root = path.dirname(repo);
  const settings = path.join(root, '.config/gh');
  await mkdir(settings, { recursive: true });
  const socket = path.join(root, 'gh.sock');
  await Bun.write(path.join(settings, 'config.yml'), `http_unix_socket: ${socket}\n`);
  await Bun.write(path.join(settings, 'hosts.yml'), 'github.com:\n  oauth_token: made-up\n');
  const statuses: object[] = [];
  const server = Bun.serve({
    fetch: async (request) => {
      const { pathname: place } = new URL(request.url);
      if (place === '/graphql') {
        return Response.json({
          data: { repository: { url: 'https://github.com/team/project' } },
        });
      }
      if (request.method === 'GET') {
        return Response.json({ message: 'No commit found' }, { status: NOT_FOUND });
      }
      statuses.push({ ...status.parse(await request.json()), place });
      return Response.json({}, { status: 201 });
    },
    unix: socket,
  });
  return {
    statuses,
    [Symbol.dispose]: () => {
      void server.stop(true);
    },
  };
}

function digest(command: string): string {
  return new Bun.CryptoHasher('sha256').update(command).digest('hex');
}
