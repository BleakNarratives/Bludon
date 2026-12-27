import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createAgentDesktop } from './index.ts';

setDefaultTimeout(60_000);

const computer = createAgentDesktop(path.join(tmpdir(), `udon-none-${Bun.randomUUIDv7()}`));

describe('what the agent cannot do', () => {
  it.each([
    ['clipboard_get', {}],
    ['list_notifications', {}],
    ['close_app', { app: 'Udon Nothing' }],
    ['batch', {}],
    ['launch', { app: 'Udon Nothing', args: ['--remote-debugging-port=1'] }],
    ['launch', { app: 'Udon Nothing', env: ['A=b'] }],
    ['press', { combo: 'cmd+q', force: true }],
    ['snapshot', { surface: 'notification-center' }],
    ['screenshot', {}],
    ['screenshot', { app: null }],
    ['screenshot', { app: ' ' }],
    ['snapshot', { app: null }],
  ])('refuses %s with %j', async (action, input) => {
    await expect(computer.run(action, input)).rejects.toThrow(
      /^(?:There is no|"\w+" does not take|The "surface" is|A picture is of one window|The "\w+" cannot be empty)/u,
    );
  });
});

/** It looks for a program that nobody has, so it sees no window of the developer. */
describe.skipIf(Bun.which('agent-desktop') === null)('with agent-desktop', () => {
  it('says that a program does not run', async () => {
    await expect(computer.run('find', { app: 'Udon Nothing', role: 'button' })).rejects.toThrow(
      'Udon Nothing',
    );
  });
});
