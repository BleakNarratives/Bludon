import type { UdonScreen } from './terminal.fixture.ts';

export const ENTER = '\r';

/** Opens the list of places. */
export async function openPlaces(screen: UdonScreen): Promise<string> {
  await screen.press(`/sandbox${ENTER}`);
  return screen.waitFor('Always open this project');
}

/** Opens the machine where the session works. */
export async function openMachine(screen: UdonScreen): Promise<void> {
  await openPlaces(screen);
  await screen.press(ENTER);
}

/** Chooses a place by its name, and says yes. The session has to be idle. */
export async function moveTo(screen: UdonScreen, name: string): Promise<string> {
  await openPlaces(screen);
  await screen.press(name);
  await screen.press(ENTER);
  const question = await screen.waitFor('enter moves');
  await screen.press(ENTER);
  return question;
}
