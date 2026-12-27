/** How Bun, Jest, Vitest, pytest, Cargo and others count the tests that they left out. */
const COUNT = /\b(?<count>\d+) (?:ignored|pending|skip|skipped|todo)\b/gu;
/** How Node and Maven do it: the number comes last, or behind a sign. */
const COUNT_AFTER =
  /\b(?:ignored|pending|skip|skipped|todo)(?:[:=] ?| (?=\d+\s*$))(?<count>\d+)/gimu;

/**
 * Finds how many tests did not run, for example because the sandbox has no Docker. A tool can say
 * the same number twice, so this is the largest one and not the sum.
 */
export function countSkippedTests(output: string): number {
  const text = Bun.stripANSI(output);
  const found = [...text.matchAll(COUNT), ...text.matchAll(COUNT_AFTER)];
  return Math.max(0, ...found.map(({ groups }) => Number(groups?.['count'])));
}

export interface SkipCounter {
  readonly add: (chunk: Buffer) => void;
  readonly finish: () => number;
}

/** Counts in an output of any length, also where the kept text leaves out the middle. */
export function createSkipCounter(): SkipCounter {
  const decoder = new TextDecoder();
  let rest = '';
  let count = 0;
  return {
    add: (chunk) => {
      rest += decoder.decode(chunk, { stream: true });
      // A chunk can end inside of a line.
      const end = rest.lastIndexOf('\n') + 1;
      count = Math.max(count, countSkippedTests(rest.slice(0, end)));
      rest = rest.slice(end);
    },
    finish: () => Math.max(count, countSkippedTests(rest + decoder.decode())),
  };
}
