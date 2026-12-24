import { showScreen } from './interactive.ts';

/** Opens the home of the agents that work without a screen. */
export async function showAgents(): Promise<void> {
  if (!process.stdin.isTTY) {
    throw new Error('This screen needs a terminal.');
  }
  await showScreen({ model: undefined, showsAgents: true });
}
