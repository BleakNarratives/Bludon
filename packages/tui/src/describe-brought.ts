import type { Delivery } from './backend.ts';

/** Says which files the project got from the copy. */
export function describeBrought({ apart, files }: Delivery, left: readonly string[]): string {
  const count = files.length - left.length;
  const lines = [`Your project has ${count} ${count === 1 ? 'file' : 'files'} from this copy now.`];
  if (left.length > 0) {
    lines.push(`Something private is in the way of these: ${left.join(', ')}`);
  }
  if (apart.length > 0) {
    lines.push(`You changed these too, and yours stayed: ${apart.join(', ')}`);
  }
  return lines.join('\n');
}

/** Says why there is nothing to bring. Gives nothing when there is something. */
export function describeNothingToBring(delivery: Delivery | undefined): string | undefined {
  if (delivery === undefined) {
    return 'This session works in your project itself, so it has all files.';
  }
  return delivery.files.length + delivery.apart.length === 0
    ? 'Your project has all of this work already.'
    : undefined;
}
