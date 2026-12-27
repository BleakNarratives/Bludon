import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import path from 'node:path';

import { removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';

setDefaultTimeout(120_000);

const create = {
  args: { args: { title: 'buy noodles' }, call: 'mcp__tasks__create_task' },
  tool: 'tool_search',
} as const;
const PROGRAM = Bun.fileURLToPath(new URL('service.fixture.ts', import.meta.url));

/** A desk with a service that is a program on the computer of the developer. */
async function connect(): Promise<{ readonly desk: Desk; readonly tasks: string }> {
  const desk = await createDesk();
  const tasks = path.join(desk.home, 'tasks');
  const place = { args: [PROGRAM, tasks], command: process.execPath };
  await Bun.write(
    path.join(desk.home, 'config.yaml'),
    `services:\n  tasks: ${JSON.stringify(place)}\n`,
  );
  return { desk, tasks };
}

describe.skipIf(Bun.which('docker') === null)('an agent in a container', () => {
  it('uses a service that is a program on the computer of the developer', async () => {
    const { desk, tasks } = await connect();

    await desk.run(
      ['run', '--sandbox', 'local:docker', 'write a task'],
      [create, { repeat: 'results' }],
    );
    await removeSandboxes(desk);

    await expect(Bun.file(tasks).text()).resolves.toBe('buy noodles\n');
  });

  it('asks in manual mode before it changes something in a service, and not for a command', async () => {
    const { desk, tasks } = await connect();
    await Bun.write(path.join(desk.home, 'state', 'screen.json'), '{"mode":"manual"}');
    const screen = await desk.open(
      [{ args: { command: 'echo from the sandbox' }, tool: 'bash' }, create, { repeat: 'results' }],
      ['--sandbox', 'local:docker'],
    );

    await screen.waitFor('What should we make?');
    await screen.press('go\r');
    const asked = await screen.waitFor('Do this in a service?');
    await screen.press('\u001B');
    await screen.waitFor('said no to this step');
    await screen[Symbol.asyncDispose]();
    await removeSandboxes(desk);

    expect(asked).toContain('buy noodles');
    await expect(Bun.file(tasks).exists()).resolves.toBeFalse();
  });
});
