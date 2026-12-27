import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { testCloudProvider } from '@udon/provider-tests';

import { createDockerCompany, KEY } from './docker-company.fixture.ts';

const hasDocker = Bun.which('docker') !== null;
const company = path.join(tmpdir(), `udon-company-${Bun.randomUUIDv7()}`);

beforeAll(async () => {
  await Bun.write(path.join(company, 'docker-company.key'), KEY);
});

testCloudProvider('a company', {
  create: createDockerCompany,
  findKeyHome: () => (hasDocker ? company : ''),
});

describe.skipIf(!hasDocker)('the key of a company', () => {
  it('stays on this computer when the company accepts it, for the developer only', async () => {
    const home = await createHome();
    const { account, check } = createDockerCompany(home);

    await account?.connect(` ${KEY}\n`);
    const { mode } = await stat(path.join(home, 'docker-company.key'));

    expect((mode % 0o1000).toString(8)).toBe('600');
    await expect(check?.()).resolves.toStrictEqual({ state: 'ready' });
  });

  it('is not kept when the company refuses it', async () => {
    const { account, check } = createDockerCompany(await createHome());

    await expect(account?.connect('wrong')).rejects.toThrow('does not know this key');

    await expect(check?.()).resolves.toStrictEqual({ state: 'unconnected' });
  });

  it('is gone after a logout', async () => {
    const provider = createDockerCompany(await createHome());
    await provider.account?.connect(KEY);

    await provider.account?.disconnect();

    await expect(provider.create()).rejects.toThrow('udon login docker-company');
  });
});

async function createHome(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), 'udon-company-'));
}
