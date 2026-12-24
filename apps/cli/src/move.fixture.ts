import type { UdonScreen } from './terminal.fixture.ts';

export const ENTER = '\r';
const CTRL_G = '\u0007';

/** Opens the list of places. The session has to be idle. */
export async function openPlaces(screen: UdonScreen): Promise<void> {
  await screen.press(`/sandbox${ENTER}`);
  await screen.waitFor('goes to another place');
  await screen.press(CTRL_G);
  await screen.waitFor('Go on in another place');
}

/** Chooses a place by its name, and says yes. */
export async function moveTo(screen: UdonScreen, name: string): Promise<string> {
  await openPlaces(screen);
  await screen.press(name);
  await screen.press(ENTER);
  const question = await screen.waitFor('enter moves');
  await screen.press(ENTER);
  return question;
}
