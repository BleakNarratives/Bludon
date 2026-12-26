import { describe, expect, it, setDefaultTimeout } from 'bun:test';

import { findFreePort, removeSandboxes } from './containers.fixture.ts';
import { createDesk } from './desk.fixture.ts';
import type { Desk } from './desk.fixture.ts';
import { writeRecipe } from './recipe.fixture.ts';

// Saving an image takes long while other programs use the disk of the engine.
setDefaultTimeout(240_000);

const DOCKER = ['--sandbox', 'local:docker'] as const;
/** Keeps what it gets in its memory, and writes it only when somebody asks it to end. */
const DATABASE = `
import http.server, pathlib, signal, sys
file = pathlib.Path('/opt/data')
rows = file.read_text() if file.exists() else ''
class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.answer()
    def do_POST(self):
        global rows
        rows += self.path[1:]
        self.answer()
    def answer(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(rows.encode())
def end(*_):
    file.write_text(rows)
    sys.exit()
signal.signal(signal.SIGTERM, end)
http.server.HTTPServer(('127.0.0.1', 5000), Handler).serve_forever()
`;
const RECIPE = `
services:
  database: { run: python3 database.py, ready: curl -fs localhost:5000 }
prepare: { run: curl -fs localhost:5000 | grep -q seed || curl -fs -X POST localhost:5000/seed }
servers:
  web: { run: python3 -m http.server 8000, port: 8000 }
check: test "$(curl -fs localhost:5000)" = seed && curl -fs localhost:8000/README.md
`;
const READ = {
  args: { command: 'echo "rows: $(curl -s localhost:5000)"; curl -s localhost:8000/README.md' },
  tool: 'bash',
} as const;
const ADD = { args: { command: 'curl -s -X POST localhost:5000/more' }, tool: 'bash' } as const;

describe.skipIf(Bun.which('docker') === null)('the programs of a recipe', () => {
  it('run in each new sandbox, with their data and the newest files', async () => {
    const desk = await openDesk();
    await writeRecipe(desk, RECIPE);
    const proof = await desk.tell(['environment', ...DOCKER], '');
    await desk.file('README.md').write('A newer text');

    const { events, text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [READ, { repeat: 'results' }],
    );
    await removeSandboxes(desk);

    expect(proof.exitCode).toBe(0);
    expect(text).toContain('rows: seed\nA newer text');
    expect(text).toContain('run in the background: database, web');
    expect(events.filter((event) => event.type === 'environment')).toMatchObject([
      { state: 'starts', title: 'start database' },
      { state: 'ready', title: 'start database' },
      { state: 'starts', title: 'start web' },
      { state: 'ready', title: 'start web' },
    ]);
  });

  it('go on with their data when the developer comes back', async () => {
    const desk = await openDesk();
    await writeRecipe(desk, RECIPE);
    await desk.tell(['environment', ...DOCKER], '');

    await desk.run(['run', ...DOCKER, 'work'], [ADD, { text: 'Ok' }]);
    const { text } = await desk.run(['resume', 'again'], [READ, { repeat: 'results' }]);
    await removeSandboxes(desk);

    expect(text).toContain('rows: seedmore');
  });

  it('are on the computer of the developer again, before the agent works', async () => {
    const desk = await openDesk();
    const port = findFreePort();
    await writeRecipe(
      desk,
      `servers: { web: { run: python3 -m http.server ${port}, port: ${port} } }`,
    );
    await desk.tell(['environment', ...DOCKER], '');
    const { events } = await desk.run(['run', ...DOCKER, 'work'], [{ text: 'Ok' }]);
    const opened = events.find((event) => event.type === 'session_opened');

    await using screen = await desk.open([], ['--resume', String(opened?.sessionId)]);
    await screen.waitFor(`:${port}`);
    const response = await fetch(`http://localhost:${port}/README.md`);
    await screen.press('\u0003');
    await screen.exited;
    await removeSandboxes(desk);

    expect(response.status).toBe(200);
  });

  it('start again when their part of the recipe changed', async () => {
    const desk = await openDesk();
    await writeRecipe(desk, 'servers: { web: { run: python3 -m http.server 8000, port: 8000 } }');
    await desk.tell(['environment', ...DOCKER], '');
    const change = `sed -i 's/8000/8001/g' .udon/environment.yaml`;

    const { text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        { args: { command: change }, tool: 'bash' },
        {
          args: {
            command: 'curl -s localhost:8001/README.md; curl -s localhost:8000 || echo gone',
          },
          tool: 'bash',
        },
        { repeat: 'results' },
      ],
    );
    await removeSandboxes(desk);

    expect(text).toContain('gone');
  });

  it('keep their data as it is when only the packages changed', async () => {
    const desk = await openDesk();
    await writeRecipe(
      desk,
      `install: { run: echo run >> /opt/packages, when-changed: ['*.lock'] }
prepare: { run: echo run >> /opt/rows, when-changed: ['*.sql'] }`,
    );
    await desk.tell(['environment', ...DOCKER], '');
    await desk.file('my.lock').write('1');
    const count = 'echo "packages $(wc -l < /opt/packages), rows $(wc -l < /opt/rows)"';

    const { text } = await desk.run(
      ['run', ...DOCKER, 'work'],
      [
        { args: { command: count }, tool: 'bash' },
        { args: { command: `echo 1 > my.sql` }, tool: 'bash' },
        { args: { command: count }, tool: 'bash' },
        { repeat: 'results' },
      ],
    );
    await removeSandboxes(desk);

    expect(text).toContain('packages 2, rows 1');
    expect(text).toContain('packages 2, rows 2');
  });

  it('say why they do not start', async () => {
    const desk = await openDesk();
    await writeRecipe(desk, 'servers: { web: { run: echo no config; exit 4, port: 8000 } }');

    const { exitCode, shown } = await desk.tell(['environment', ...DOCKER], '');

    expect(exitCode).toBe(1);
    expect(shown).toContain('no config');
    expect(shown).toContain('exit code 4');
  });
});

async function openDesk(): Promise<Desk> {
  const desk = await createDesk();
  await desk.file('database.py').write(DATABASE);
  return desk;
}
