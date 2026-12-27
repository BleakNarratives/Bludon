export interface ProvenCheck {
  /** The name of the job in CI. */
  readonly name: string;
  /** The command that passed. */
  readonly command: string;
}

export interface ProvenCommit {
  readonly commit: string;
  /** The commit of the base branch that the work has. Missing when each base is good. */
  readonly base: string | undefined;
  readonly checks: readonly ProvenCheck[];
  /** The repository on this computer. */
  readonly folder: string;
}

/** Holds the repository of a team, and runs its CI. */
export interface CodeHost {
  readonly name: string;
  /** Tells the host which checks passed. The host knows who says it. */
  readonly publish: (proven: ProvenCommit) => Promise<void>;
}
