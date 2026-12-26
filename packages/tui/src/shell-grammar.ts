import { getTreeSitterClient } from '@opentui/core';
import queries from 'tree-sitter-bash/queries/highlights.scm' with { type: 'file' };
import grammar from 'tree-sitter-bash/tree-sitter-bash.wasm' with { type: 'file' };

export const SHELL = 'bash';

/** OpenTUI knows the colors of TypeScript and Markdown, but not those of a shell command. */
export function addShellGrammar(): void {
  getTreeSitterClient().addFiletypeParser({
    aliases: ['sh', 'shell', 'zsh'],
    filetype: SHELL,
    queries: { highlights: [queries] },
    wasm: grammar,
  });
}
