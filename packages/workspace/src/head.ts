/** The branch that a folder is on, and its newest commit. */
export interface Head {
  readonly branch: string;
  readonly commit: string;
}

export function isSameHead(first: Head | undefined, second: Head | undefined): boolean {
  return first?.branch === second?.branch && first?.commit === second?.commit;
}

/** The agent controls the sandbox. Anything but an id could reach git as an option. */
export function isId(text: string | undefined): text is string {
  return text !== undefined && /^[0-9a-f]{40}$/u.test(text);
}

/** Gives nothing without a commit or a branch, for example in the middle of a rebase. */
export function parseHead(
  commit: string | undefined,
  branch: string | undefined,
): Head | undefined {
  const isBranch = branch !== undefined && /^refs\/heads\/[^\s~^:?*[\\]+$/u.test(branch);
  return isBranch && isId(commit) ? { branch, commit } : undefined;
}
