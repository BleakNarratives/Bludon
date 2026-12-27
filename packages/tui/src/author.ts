import { clean } from '@udon/events';

const MAX_NAME = 30;
const START = '[An agent that uses this screen wrote this, not the developer.';
/** A message from before 2026-12-27 has no name. */
const SIGNATURE = new RegExp(
  `\\n\\n${RegExp.escape(START)}(?: Its name: (?<name>[\\w .-]{1,${MAX_NAME}}))?\\]$`,
  'u',
);
const NAMELESS = 'agent';

/** The agent of the session and the record know the author only by these words. */
export function signAsGuest(message: string, name: string): string {
  // The name comes from another program, and the agent of the session reads it.
  const known = clean(name)
    .replaceAll(/[^\w .-]/gu, '')
    .slice(0, MAX_NAME)
    .trim();
  return `${message}\n\n${START} Its name: ${known === '' ? NAMELESS : known}]`;
}

/** Takes the signature off, because the screen shows the author above the message. */
export function readAuthor(text: string): { readonly guest?: string; readonly text: string } {
  const found = SIGNATURE.exec(text);
  return found === null
    ? { text }
    : { guest: found.groups?.['name'] ?? NAMELESS, text: text.slice(0, found.index) };
}
