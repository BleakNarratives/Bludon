import { clean, GUEST_MARK } from '@udon/events';

const MAX_NAME = 30;
/** A message from before 2026-12-27 has no name. */
const SIGNATURE = new RegExp(
  `\\n\\n${RegExp.escape(GUEST_MARK)}(?: Its name: (?<name>[\\w .-]{1,${MAX_NAME}}))?\\]$`,
  'u',
);
const NAMELESS = 'agent';
/** Each text that Udon puts before a message for the agent starts so, and the chat does not show it. */
const UDON = '[Udon';

/**
 * The agent of the session and the record know the author only by these words. A guest cannot write
 * in the name of Udon, because the chat would hide that from the developer.
 */
export function signAsGuest(message: string, name: string): string {
  // The name comes from another program, and the agent of the session reads it.
  const known = clean(name)
    .replaceAll(/[^\w .-]/gu, '')
    .slice(0, MAX_NAME)
    .trim();
  const text = message.replaceAll(UDON, '(Udon');
  return `${text}\n\n${GUEST_MARK} Its name: ${known === '' ? NAMELESS : known}]`;
}

/** Takes the signature off, because the screen shows the author above the message. */
export function readAuthor(text: string): { readonly guest?: string; readonly text: string } {
  const found = SIGNATURE.exec(text);
  return found === null
    ? { text }
    : { guest: found.groups?.['name'] ?? NAMELESS, text: text.slice(0, found.index) };
}
