import type { Item } from './items.ts';

/** Gives the place of a step that has not ended, or -1. Without a title, any step counts. */
export function findRunningStep(items: readonly Item[], title?: string): number {
  return items.findLastIndex(
    (item) =>
      item.kind === 'note' &&
      item.step?.state === 'starts' &&
      (title === undefined || item.step.title === title),
  );
}

export function stopSteps(items: Item[]): void {
  for (const [index, item] of items.entries()) {
    if (item.kind === 'note' && item.step?.state === 'starts') {
      items[index] = { ...item, step: { ...item.step, state: 'stopped' } };
    }
  }
}
