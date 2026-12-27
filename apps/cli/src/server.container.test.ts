import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { createServer } from './server.fixture.ts';
import type { Person, Server } from './server.fixture.ts';
import type { UdonScreen } from './terminal.fixture.ts';

setDefaultTimeout(600_000);

const CONTROL_R = '\u0012';
const SHIFT_TAB = '\u001B[Z';
const ENTER = '\r';

/** The agent works until the test lets it go on. */
const WORK = [
  {
    args: {
      command:
        'touch started; for turn in $(seq 1200); do [ -e go ] && break; sleep 0.1; done; echo ok > done',
    },
    tool: 'bash',
  },
  { text: 'All of it is ready.' },
] as const;

const WAIT_FOR_START = 'until [ -e started ]; do sleep 0.1; done';

describe.skipIf(Bun.which('docker') === null)('a session on a server', () => {
  it('goes on while the network is away, and shows what came in the meantime once', async () => {
    await using server = await createServer();
    await server.setAnswers([...WORK, { text: 'And the door too.' }]);
    const developer = await server.createPerson('developer');
    await server.allow(developer.key);
    await using screen = await server.join(developer);
    await screen.waitFor('What should');
    await screen.press(`do the long job${ENTER}`);
    await server.run(WAIT_FOR_START);

    await server.cut();
    await screen.waitFor('The connection to the server is lost.');
    await server.run('touch go');
    await screen.waitFor('The server is there again.');
    const shown = await screen.waitFor('All of it is ready.');
    await screen.press(`and the door${ENTER}`);

    expect(shown.split('All of it is ready.')).toHaveLength(2);
    expect(shown.split('do the long job')).toHaveLength(2);
    await expect(screen.waitFor('And the door too.')).resolves.toContain('and the door');
  });

  it('asks again when the network is back, and the answer counts', async () => {
    await using server = await createServer();
    await server.setAnswers([
      { args: { command: 'echo blue > wall.txt' }, tool: 'bash' },
      { text: 'It is blue.' },
    ]);
    const developer = await server.createPerson('developer');
    await server.allow(developer.key);
    await using screen = await server.join(developer);
    await screen.waitFor('What should');
    await screen.press(SHIFT_TAB);
    await screen.press(SHIFT_TAB);
    await screen.waitFor('manual mode');
    await screen.press(`paint the wall${ENTER}`);
    await screen.waitFor('Run this command?');

    await server.freeze();
    await screen.waitFor('The connection to the server is lost.');
    await screen.waitFor('The server is there again.');
    await screen.waitFor('Run this command?');
    await screen.press(CONTROL_R);

    await screen.waitFor('It is blue.');
    await expect(server.run('cat wall.txt')).resolves.toBe('blue');
  });

  it('works on after the laptop closed, and another computer goes on with it', async () => {
    await using server = await createServer();
    await server.setAnswers(WORK);
    const [laptop, desktop] = [
      await server.createPerson('laptop'),
      await server.createPerson('desktop'),
    ];
    await server.allow(laptop.key);
    await server.allow(desktop.key);
    const closed = await server.join(laptop);
    await closed.waitFor('What should');
    await closed.press(`do the long job${ENTER}`);
    await server.run(WAIT_FOR_START);
    await closed[Symbol.asyncDispose]();

    await server.run('touch go; until [ -e done ]; do sleep 0.1; done');
    await using screen = await server.join(desktop, ['--resume']);
    await screen.waitFor('do the long job');
    await screen.press(ENTER);

    await expect(screen.waitFor('All of it is ready.')).resolves.toContain('do the long job');
  });

  it('lets a guest write, and the developer keeps the rights', async () => {
    await using server = await createServer();
    const { guest, screen } = await openForAnna(server);

    await guest.press(`paint the wall${ENTER}`);
    await screen.waitFor('a guest of this session');
    await screen.waitFor('Run this command?');
    const seen = await guest.waitFor('paint the wall');
    await screen.waitFor('manual mode');
    await screen.press(CONTROL_R);
    await guest.waitFor('It is blue.');
    await server.run('udon uninvite anna');

    expect(seen).not.toContain('Run this command?');
    await expect(guest.waitFor('does not count any more')).resolves.toContain('It is blue.');
    await expect(screen.waitUntilGone('anna writes here')).resolves.toContain('It is blue.');
  });

  it('runs no command of a guest', async () => {
    await using server = await createServer();
    const { anna, guest } = await openForAnna(server);

    await guest.press(`!touch own-command${ENTER}`);
    await guest.waitFor('Only the developer can use commands.');
    // The key of the guest opens the door of Udon, whatever the guest asks SSH for.
    const answer = await anna.ssh('touch other-command; id');

    expect(answer).toStartWith('udon-door 1');
    expect(answer).not.toContain('uid=');
    await expect(server.run('ls')).resolves.toBe('README.md');
  });
});

interface Visit {
  readonly anna: Person;
  readonly guest: UdonScreen;
  readonly screen: UdonScreen;
}

/** A session of the developer with one answer, and anna looks at it. */
async function openForAnna(server: Server): Promise<Visit> {
  await server.setAnswers([
    { text: 'Hello.' },
    { args: { command: 'echo blue > wall.txt' }, tool: 'bash' },
    { text: 'It is blue.' },
  ]);
  const developer = await server.createPerson('developer');
  const anna = await server.createPerson('anna');
  await server.allow(developer.key);
  const screen = await server.join(developer);
  await screen.waitFor('What should');
  await screen.press(`hello${ENTER}`);
  await screen.waitFor('Hello.');
  await server.allow(
    await server.run(
      `echo '${anna.key.trim()}' > ~/anna.pub && udon invite anna --key ~/anna.pub --write`,
    ),
  );
  const guest = await server.join(anna);
  await guest.waitFor('Hello.');
  await screen.waitFor('anna writes here');
  return { anna, guest, screen };
}
