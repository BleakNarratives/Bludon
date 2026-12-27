import { Database } from 'bun:sqlite';

import type { MemoryText } from './memory-text.ts';

export interface NamedMemory extends MemoryText {
  readonly name: string;
}

/** Finds the memories that fit the words best. One word is enough, and the best one comes first. */
export function findMemories<One extends NamedMemory>(
  memories: readonly One[],
  words: string,
  max: number,
): readonly One[] {
  const wanted = simplify(words).match(/[\p{L}\p{N}]+/gu);
  if (wanted === null) {
    return [];
  }
  using database = new Database(':memory:');
  database.run(
    "CREATE VIRTUAL TABLE memories USING fts5(name, fact, details, tokenize = 'unicode61 remove_diacritics 2')",
  );
  const add = database.query(
    'INSERT INTO memories (rowid, name, fact, details) VALUES (?, ?, ?, ?)',
  );
  database.transaction(() => {
    for (const [index, { details, fact, name }] of memories.entries()) {
      add.run(index + 1, simplify(name), simplify(fact), simplify(details));
    }
  })();
  const query = wanted.map((word) => `"${word}"*`).join(' OR ');
  const rows = database
    .query<{ readonly rowid: number }, [string, number]>(
      'SELECT rowid FROM memories WHERE memories MATCH ? ORDER BY rank LIMIT ?',
    )
    .all(query, max);
  return rows.flatMap(({ rowid }) => memories[rowid - 1] ?? []);
}

/** SQLite takes the marks off all letters, but the Turkish "ı" is a letter of its own. */
function simplify(text: string): string {
  return text.replaceAll('ı', 'i');
}
