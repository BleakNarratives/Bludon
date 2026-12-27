/** Who came through the gate, as the server knows them. */
export interface Entered {
  /** Missing for the developer. */
  readonly guest: { readonly mayWrite: boolean; readonly name: string } | undefined;
  /** The Udon of the server. */
  readonly version: string;
}

/** A session that a guest can see. */
export interface SharedSession {
  readonly id: string;
  readonly isOpen: boolean;
  readonly title: string;
}
