/** How Bun, Jest, Vitest, pytest, Cargo and others count the tests that they left out. */
const COUNT = /\b(?<count>\d+) (?:ignored|pending|skip|skipped|todo)\b/gu;

/**
 * Finds how many tests did not run, for example because the sandbox has no Docker. A tool can say
 * the same number twice, so this is the largest one and not the sum.
 */
export function countSkippedTests(output: string): number {
  return Math.max(0, ...output.matchAll(COUNT).map(({ groups }) => Number(groups?.['count'])));
}
