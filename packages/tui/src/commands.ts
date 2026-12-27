export const COMMANDS = [
  { hint: 'themes, grain, vignette and bloom', name: 'theme' },
  { hint: 'choose or connect a model', name: 'model' },
  { hint: 'services that the agent can use, for example Linear', name: 'mcp' },
  { hint: 'what agents may do without you', name: 'mode' },
  { hint: 'what Udon changed', name: 'changes' },
  { hint: 'test the project in a clean sandbox, and see the result', name: 'check' },
  { hint: 'agents watch for what matters to you: /care <your words>', name: 'care' },
  { hint: 'the jobs of the project do a request: /flow <request>', name: 'flow' },
  {
    hint: 'many agents do a request at the same moment: /fleet <request>, or /fleet setup',
    name: 'fleet',
  },
  { hint: 'bring the work of a copy to your project', name: 'apply' },
  { hint: 'choose where Udon works, and see its machine', name: 'sandbox' },
  { hint: 'an agent writes the recipe, so this project can run in a sandbox', name: 'setup' },
  { hint: 'the servers of the sandbox, on your computer', name: 'ports' },
  { hint: 'files that wait for you', name: 'questions' },
  { hint: 'what the agent decided without you', name: 'decisions' },
  { hint: 'what Udon remembers for later sessions', name: 'memories' },
  { hint: 'what you may have missed in the work', name: 'note' },
  { hint: 'each command and file', name: 'log' },
  { hint: 'open or close all details in the chat', name: 'details' },
  { hint: 'go on with an earlier session', name: 'sessions' },
  { hint: 'give this session a name: /rename <name>', name: 'rename' },
  { hint: 'what works in the background, in all projects', name: 'agents' },
  { hint: 'old sessions that still hold work', name: 'clean' },
  { hint: 'start a new session', name: 'new' },
  { hint: 'leave, and let the agent finish its work', name: 'background' },
  { hint: 'let your other agents use this screen, or end that', name: 'share' },
  { hint: 'keys', name: 'help' },
  { hint: 'leave', name: 'exit' },
] as const;

export type Command = (typeof COMMANDS)[number];
export type CommandName = Command['name'];

/** The command in this text, and what stands behind it. Only `/rename` takes something. */
export function readCommand(
  text: string,
): { readonly name: CommandName; readonly rest?: string } | undefined {
  const rest = /^\/rename\s(?<rest>[^]*)$/u.exec(text.trimStart())?.groups?.['rest'];
  return rest === undefined
    ? COMMANDS.find(({ name }) => text.trim() === `/${name}`)
    : { name: 'rename', rest };
}

/** The command for the shell behind the exclamation mark. Nothing when the text is a message. */
export function readOwnCommand(text: string): string | undefined {
  return /^\s*!(?<command>[^]*\S)\s*$/u.exec(text)?.groups?.['command']?.trim();
}

/** It belongs into the chat, because no agent should get it as a message. */
export function isForChat(text: string): boolean {
  return findCommands(text) !== undefined || readOwnCommand(text) !== undefined;
}

/** The commands that fit what stands after the slash. Nothing when the text is a message. */
export function findCommands(text: string): readonly Command[] | undefined {
  const word = /^\/(?<word>\w*)$/u.exec(text)?.groups?.['word'];
  return word === undefined
    ? undefined
    : COMMANDS.filter(({ name }) => name.startsWith(word.toLowerCase()));
}
