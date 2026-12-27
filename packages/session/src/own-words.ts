import { isFromGuest } from '@udon/events';

import { toPlainLine } from './work.ts';

/** Shorter words are in many messages, and say nothing alone. */
const MIN_CHARS = 8;
const NAME_WORDS = 5;
const MAX_NAME_CHARS = 60;

/** What the developer wrote since the session was opened, in whole sentences. */
export class OwnWords {
  #heard = '';

  public hear(message: string): void {
    if (!isFromGuest(message)) {
      this.#heard += `\n${toSentences(message)}`;
    }
  }

  /** A part of a sentence does not count: "never push" without its "never" says the opposite. */
  public has(text: string): boolean {
    return text.length >= MIN_CHARS && this.#heard.includes(toSentences(text));
  }
}

/**
 * A dot after a short word or a number, and before a small letter, can be in the middle of a
 * sentence, as in "never use e.g. Docker". Where that is not clear, the developer has to say yes.
 */
const SENTENCE_END =
  /(?<=[!?]|\p{L}{3}\.)(?<!(?<!\p{L})(?i:approx|bkz|etc|excl|incl|max|min|örn)\.)\s+(?!\p{Ll})/u;

/** Each sentence between two line ends. */
function toSentences(text: string): string {
  const sentences = toPlainLine(removeHidden(text))
    .split(SENTENCE_END)
    .map((sentence) => sentence.toLowerCase().replace(/[.!]+$/u, ''));
  return `\n${sentences.join('\n')}\n`;
}

/** A model reads signs that no screen shows. Nobody can say yes to them, so a memory has none. */
export function removeHidden(text: string): string {
  return text.replaceAll(/[\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}]/gu, '');
}

/** Makes a name from the first words. Empty when they have no letters that a name can hold. */
export function toName(text: string): string {
  const words = text
    .toLowerCase()
    .replaceAll('ı', 'i')
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .match(/[a-z\d]+/gu);
  const name = (words ?? []).slice(0, NAME_WORDS).join('-');
  return name.slice(0, MAX_NAME_CHARS).replace(/-$/u, '');
}
