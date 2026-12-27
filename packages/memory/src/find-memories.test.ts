import { expect, test } from 'bun:test';

import { findMemories } from './index.ts';

const MEMORIES = [
  { details: '', fact: 'Dağıtımı yalnızca platform ekibi yapar.', name: 'dagitim' },
  {
    details: 'The old one is called billing-v1.',
    fact: 'Invoices come from Ledger.',
    name: 'bills',
  },
  { details: '', fact: 'Reviews need two people.', name: 'reviews' },
];

test.each([
  ['dagitim yapan ekip', ['dagitim']],
  ['INVOICE', ['bills']],
  ['who reviews billing?', ['bills', 'reviews']],
  ['"platform" OR (x NOT', ['dagitim']],
  ['...', []],
])('finds the memories for %p', (words, names) => {
  const found = findMemories(MEMORIES, words, 5).map(({ name }) => name);

  expect(new Set(found)).toStrictEqual(new Set(names));
});

test('gives the best ones first, and not more than wanted', () => {
  const many = Array.from({ length: 300 }, (...[, index]) => ({
    details: '',
    fact: `Service ${index} runs in Frankfurt.`,
    name: `service-${index}`,
  }));

  const found = findMemories(many, 'service 217', 3).map(({ name }) => name);

  expect(found).toHaveLength(3);
  expect(found[0]).toBe('service-217');
});
