import type { Desk } from './desk.fixture.ts';

export async function writeRecipe(desk: Desk, text: string): Promise<void> {
  await desk.file('.udon/environment.yaml').write(`${text}\n`);
}
