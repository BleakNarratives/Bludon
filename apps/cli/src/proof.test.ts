import { expect, setDefaultTimeout, test } from 'bun:test';
import { rm } from 'node:fs/promises';

import { createProofDesk } from './proof.fixture.ts';

// Other programs can keep the computer busy.
setDefaultTimeout(60_000);

const RECIPE = 'proof: { checks: { lint: exit 0 } }';

test('needs the newest commits of the base branch', async () => {
  const desk = await createProofDesk(RECIPE);
  const tree = await desk.gitThere('rev-parse', 'main^{tree}');
  const next = await desk.gitThere('commit-tree', '-p', 'main', '-m', 'Of a teammate', tree);
  await desk.gitThere('update-ref', 'refs/heads/main', next);

  const { exitCode, shown } = await desk.tell(['proof'], '');

  expect(exitCode).toBe(1);
  expect(shown).toContain('git pull --no-rebase origin main');
});

test('reads the checks from the commit and not from the folder', async () => {
  const desk = await createProofDesk('check: exit 0');
  await desk.file('.udon/environment.yaml').write(RECIPE);

  const { exitCode, shown } = await desk.tell(['proof'], '');

  expect(exitCode).toBe(1);
  expect(shown).toContain('names no check that CI can trust');
});

test('runs nothing of a project that the developer did not allow', async () => {
  const desk = await createProofDesk(RECIPE);
  await rm(desk.home, { force: true, recursive: true });

  const { exitCode, shown } = await desk.tell(['proof'], '');

  expect(exitCode).toBe(1);
  expect(shown).toContain('udon environment');
});

test('gives no proof without a wall around the check', async () => {
  const desk = await createProofDesk(RECIPE);

  const { exitCode, shown } = await desk.tell(['proof', '--sandbox', 'local:folder'], '');

  expect(exitCode).toBe(1);
  expect(shown).toContain('has no wall');
});
