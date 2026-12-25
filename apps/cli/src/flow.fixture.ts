import type { FakeStep } from '@udon/model-fake';

import type { Desk } from './desk.fixture.ts';

const ENTER = '\r';
const CONTROL_R = '\u0012';

export const JOBS = `jobs:
  build:
    needs: plan
    do: Write the code.
  plan:
    do: Write a plan.
    approval: true
`;

/** Starts a flow in a project where the developer allows the jobs. */
export async function startFlow(
  desk: Desk,
  answers: readonly FakeStep[],
  jobs = JOBS,
): ReturnType<Desk['open']> {
  await desk.file('.udon/config.yaml').write(jobs);
  const screen = await desk.open(answers);
  await screen.waitFor('What should we make?');
  await screen.press(`/flow add a lamp${ENTER}`);
  await screen.waitFor('Let these agents do the work?');
  await screen.press(CONTROL_R);
  return screen;
}
