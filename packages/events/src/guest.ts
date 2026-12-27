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

/** Stands at the end of each message that an agent wrote at the screen of the developer. */
export const GUEST_MARK = '[An agent that uses this screen wrote this, not the developer.';
/** The same for a person that the developer invited to the session. */
export const PERSON_MARK = '[An invited person wrote this, not the developer.';

const MAX_NAME = 30;
const MARKS = [GUEST_MARK, PERSON_MARK].map((mark) => RegExp.escape(mark)).join('|');
/** A message from before 2026-12-27 has no name. */
const SIGNATURE = new RegExp(
  `\\n\\n(?:${MARKS})(?: Its name: (?<name>[\\w .-]{1,${MAX_NAME}}))?\\]$`,
  'u',
);
const NAMELESS = 'agent';
/** Each text that Udon puts before a message for the agent starts so, and the chat does not show it. */
const UDON = '[Udon';

export function isFromGuest(message: string): boolean {
  return message.includes(GUEST_MARK) || message.includes(PERSON_MARK);
}

/**
 * The agent of the session and the record know the author only by these words. A guest cannot write
 * in the name of Udon, because the chat would hide that from the developer.
 */
export function signAsGuest(message: string, name: string, mark = GUEST_MARK): string {
  // The name comes from another program, and the agent of the session reads it.
  const known = Bun.stripANSI(name)
    .replaceAll(/[^\w .-]/gu, '')
    .slice(0, MAX_NAME)
    .trim();
  const text = message.replaceAll(UDON, '(Udon');
  return `${text}\n\n${mark} Its name: ${known === '' ? NAMELESS : known}]`;
}

/** Takes the signature off, because the screen shows the author above the message. */
export function readAuthor(text: string): {
  readonly guest?: string;
  /** The developer invited them. Else it is a program. */
  readonly isPerson?: boolean;
  readonly text: string;
} {
  const found = SIGNATURE.exec(text);
  return found === null
    ? { text }
    : {
        guest: found.groups?.['name'] ?? NAMELESS,
        isPerson: found[0].includes(PERSON_MARK),
        text: text.slice(0, found.index),
      };
}
