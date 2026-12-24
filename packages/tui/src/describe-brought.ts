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
