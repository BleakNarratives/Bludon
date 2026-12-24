import type { FileChange, Trees } from './trees.ts';

const MAX_BYTES = 1_000_000;
const SIGN_LENGTH = 1;

/** Shows a change as lines with a sign and a number, for example `+12 text`. */
export function describeDifference(trees: Trees, change: FileChange): readonly string[] {
  const { after, before } = change;
  if (before !== null && after?.content === before.content) {
    return [`The mode goes from ${before.mode} to ${after.mode}`];
  }
  const [old, now] = [before, after].map((entry) =>
    entry === null ? '' : readText(trees, entry.content),
  );
  if (old === undefined || now === undefined) {
    return ['Not a text, or a very long one'];
  }
  return compareTexts(old, now);
}

/** Gives lines with a sign and a number, for example `+12 text`. */
export function compareTexts(old: string, now: string): readonly string[] {
  return Bun.diff.hunks(old, now).flatMap(({ lines, newStart, oldStart }, index) => {
    let [oldLine, newLine] = [oldStart, newStart];
    const numbered = lines.map((line) => {
      const [sign, text] = [line.slice(0, SIGN_LENGTH), line.slice(SIGN_LENGTH)];
      if (sign === '\\') {
        return text.trim();
      }
      const number = sign === '-' ? oldLine : newLine;
      oldLine += sign === '+' ? 0 : 1;
      newLine += sign === '-' ? 0 : 1;
      return `${sign}${number} ${text}`;
    });
    if (index > 0) {
      numbered.unshift('…');
    }
    return numbered;
  });
}

function readText(trees: Trees, content: string): string | undefined {
  const bytes = trees.readContent(content);
  return bytes.length > MAX_BYTES || bytes.includes(0)
    ? undefined
    : new TextDecoder().decode(bytes);
}
