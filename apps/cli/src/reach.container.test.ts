import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import path from 'node:path';

import type { FakeStep } from '@udon/model-fake';

import { removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';

setDefaultTimeout(120_000);

const RESULTS = { repeat: 'results' } as const;

function open(url: string): FakeStep {
  return { args: { steps: [{ do: 'open', url }] }, tool: 'browser' };
}

describe.skipIf(Bun.which('docker') === null)('an agent in a container', () => {
  it('reaches neither the network nor the programs of the developer', async () => {
    const desk = await createDesk();
    await Bun.write(
      path.join(desk.home, 'config.yaml'),
      'browser: agent-browser\ncomputer: cua-driver\n',
    );

    const { text } = await desk.run(
      ['run', '--sandbox', 'local:docker', 'look'],
      [
        open('http://192.168.1.1/'),
        open('http://localhost:4321/'),
        open('http://localhost.:4322/'),
        open('http://router.lan./'),
        open('file:///etc/hosts'),
        open('http://[::ffff:127.0.0.1]:4321/'),
        { args: { action: 'list_apps' }, tool: 'computer_look' },
        RESULTS,
      ],
    );
    await removeSandboxes(desk);

    const said = [
      '192.168.1.1 is in the network of the developer',
      'Port 4321 of the sandbox is not open',
      'Port 4322 of the sandbox is not open',
      'router.lan. is in the network of the developer',
      '"file:///etc/hosts" is no address of a web page',
      '7f00:1] is in the network of the developer',
      'computer_look not found',
    ];
    expect(said.filter((one) => !text.includes(one))).toStrictEqual([]);
  });
});
