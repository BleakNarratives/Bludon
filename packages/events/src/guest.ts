/** One thing that a person can do at the screen. */
export type GuestStep =
  | { readonly click: { readonly column: number; readonly row: number } }
  | { readonly press: string }
  | { readonly scroll: 'down' | 'up' }
  | { readonly type: string };

/** What the screen shows at one moment. */
export interface Picture {
  readonly text: string;
  readonly columns: number;
  readonly rows: number;
  readonly cursor: { readonly column: number; readonly row: number } | undefined;
  /** `asks`: a question must have an answer before the work goes on. */
  readonly state: 'asks' | 'rests' | 'works';
  /** What waits for the developer, and the guest cannot do. */
  readonly refuses: string | undefined;
}

/** Stands at the end of each message that a guest wrote. */
export const GUEST_MARK = '[An agent that uses this screen wrote this, not the developer.';

export function isFromGuest(message: string): boolean {
  return message.includes(GUEST_MARK);
}
