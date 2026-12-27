import type { CommandName } from './commands.ts';

/** They change only the own screen of a guest. The server refuses the rest anyway. */
const FOR_VISITORS: ReadonlySet<CommandName> = new Set(['details', 'exit', 'help', 'log', 'theme']);

/** Not the developer sits here, but somebody that they invited. */
export function isForVisitors(command: CommandName): boolean {
  return FOR_VISITORS.has(command);
}
