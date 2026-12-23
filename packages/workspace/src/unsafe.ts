import { findOutsideLinks } from './links.ts';
import type { Privacy } from './privacy.ts';
import { isSame } from './trees.ts';
import type { Trees } from './trees.ts';

/** Says if the way from one commit to another brings a private file or a link out of the project. */
export type UnsafeCheck = (before: string, after: string) => Promise<boolean>;

/**
 * A commit can hold what the sync of the files has stopped, also when a later commit takes it out.
 * What the folder of the developer has already is safe.
 */
export function createUnsafeCheck(
  trees: Trees,
  privacy: Privacy,
  readFolder: () => string,
): UnsafeCheck {
  return async (before, after) => {
    const [changes, files] = await Promise.all([
      trees.readCommits(before, after),
      trees.list(readFolder()),
    ]);
    const others = changes.filter(
      (change) => change.after !== null && !isSame(change.after, files.get(change.path)),
    );
    const added = others.filter((change) => change.before === null).map((change) => change.path);
    const [secret, links] = await Promise.all([
      privacy.pickPrivate(added),
      findOutsideLinks(trees, others),
    ]);
    return secret.size + links.length > 0;
  };
}
