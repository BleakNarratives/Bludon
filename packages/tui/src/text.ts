import { bold, fg, RGBA, StyledText, TextAttributes } from '@opentui/core';
import type { OptimizedBuffer } from '@opentui/core';

const HEX = 16;
const SPINNER = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';

/** One picture of the mark that turns while something works. */
export function drawSpinner(now: number): string {
  return SPINNER.charAt(now % SPINNER.length);
}

export interface Point {
  readonly column: number;
  readonly row: number;
}

export interface Span {
  readonly text: string;
  readonly color: RGBA;
  readonly isBold?: boolean;
}

export function toStyledText(spans: readonly Span[]): StyledText {
  return new StyledText(
    spans.map(({ color, isBold = false, text }) =>
      isBold ? bold(fg(color)(text)) : fg(color)(text),
    ),
  );
}

/** Draws one line of text. Faint text lets the ground through only when its own ground is clear. */
export function drawSpan(
  buffer: OptimizedBuffer,
  { column, row }: Point,
  { color, isBold = false, text }: Span,
): void {
  const clear = RGBA.fromInts(0, 0, 0, 0);
  const weight = isBold ? TextAttributes.BOLD : TextAttributes.NONE;
  buffer.drawText(text, column, row, color, clear, weight);
}

/** Shows in one line what a call is about. */
export function toLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim();
}

export function cut(text: string, width: number): string {
  return text.length > width ? `${text.slice(0, Math.max(0, width - 1))}…` : text;
}

/** The developer must see all that an agent gets or runs, so a character that hides or turns text shows its number. */
export function showHidden(text: string): string {
  return text.replaceAll(
    /[^\P{C}\n\t]/gu,
    (sign) => `\\u{${sign.codePointAt(0)?.toString(HEX) ?? ''}}`,
  );
}
