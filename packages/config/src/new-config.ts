import { parseDocument } from 'yaml';

import { parsePersonal } from './personal.ts';

/** The first text of `.udon/config.yaml`. It has no rules yet, so nobody needs to allow it. */
export const NEW_PROJECT_CONFIG = `# How Udon works in this project. The file belongs to git, so the whole team shares it.
#
# In the chat, "/room setup" writes rules for many agents that work at the same moment.
# In the shell, "udon setup" lets the agent describe the sandbox of this project.
`;

/**
 * Puts the names of models into the text of the personal file, and keeps all the rest with its
 * comments. A name that starts with the same model already stays as it is, with its other models.
 */
export function writeModelNames(before: string, names: Readonly<Record<string, string>>): string {
  const { models } = parsePersonal(before);
  const changed = Object.entries(names).filter(
    ([name, model]) => !Object.hasOwn(models, name) || models[name]?.[0] !== model,
  );
  if (changed.length === 0) {
    return before;
  }
  const document = parseDocument(before);
  for (const [name, model] of changed) {
    document.setIn(['models', name], model);
  }
  const text = document.toString();
  parsePersonal(text);
  return text;
}
