import type { Database } from 'bun:sqlite';

/** Nobody works on the same commit for so long. */
const KEPT_MS = 2_592_000_000;

export interface ProofKey {
  readonly project: string;
  readonly commit: string;
  /** The name of the check. */
  readonly name: string;
}

/** What the checks said about a commit in a clean sandbox. */
export interface KeptProofs {
  readonly saveProof: (key: ProofKey, proof: string) => void;
  /** Null when the check never ended for this commit. */
  readonly findProof: (key: ProofKey) => string | null;
}

export function createProofs(database: Database): KeptProofs {
  return {
    findProof: ({ commit, name, project }) =>
      database
        .query<{ proof: string }, { commit: string; name: string; project: string }>(
          'SELECT proof FROM proofs WHERE folder = $project AND commit_id = $commit AND name = $name',
        )
        .get({ commit, name, project })?.proof ?? null,
    saveProof: ({ commit, name, project }, proof) => {
      const now = Date.now();
      database.query('DELETE FROM proofs WHERE made_at < $before').run({ before: now - KEPT_MS });
      database
        .query(
          'INSERT OR REPLACE INTO proofs (folder, commit_id, name, proof, made_at) VALUES ($project, $commit, $name, $proof, $now)',
        )
        .run({ commit, name, now, project, proof });
    },
  };
}
