/** Who came through the gate, as the server knows them. */
export interface Entered {
  /** Missing for the developer. The rights are in the list of the sessions. */
  readonly guest: { readonly name: string } | undefined;
  /** The Udon of the server. */
  readonly version: string;
}

/** A session that a guest can see. */
export interface SharedSession {
  readonly id: string;
  readonly isOpen: boolean;
  /** The right is only for this session. */
  readonly mayWrite: boolean;
  readonly title: string;
}
