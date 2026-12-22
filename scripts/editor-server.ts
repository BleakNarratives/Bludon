/**
 * Shows the errors of "bun fmt" and "bun lint" in the editor while the developer types.
 * Neither command has a language server. `.zed/settings.json` starts this one.
 */
import { diffLines } from 'diff';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  createConnection,
  DiagnosticSeverity,
  ProposedFeatures,
  TextDocuments,
  TextDocumentSyncKind,
} from 'vscode-languageserver/node';
import type { Diagnostic, Range } from 'vscode-languageserver/node';
import { z } from 'zod';

const typingPauseMs = 150;

const lintErrorSchema = z.object({
  column: z.number().default(1),
  endColumn: z.number().optional(),
  endLine: z.number().optional(),
  line: z.number().default(1),
  message: z.string(),
  ruleId: z.string().nullable(),
});
const lintReportSchema = z.array(z.object({ messages: z.array(lintErrorSchema) }));

async function runBun(args: readonly string[], text: string): Promise<string> {
  const child = Bun.spawn([process.execPath, ...args], {
    stderr: 'ignore',
    stdin: new Blob([text]),
    stdout: 'pipe',
    windowsHide: true,
  });
  return child.stdout.text();
}

/** Lines and columns count from 1 in the report and from 0 in the editor. */
function readRange(found: z.infer<typeof lintErrorSchema>): Range {
  const { column, endColumn = column + 1, endLine = found.line, line } = found;
  return {
    end: { character: endColumn - 1, line: endLine - 1 },
    start: { character: column - 1, line: line - 1 },
  };
}

async function findLintErrors(path: string, text: string): Promise<Diagnostic[]> {
  const output = await runBun(
    ['lint', '--no-script', '--format=json', '--stdin', `--stdin-filename=${path}`],
    text,
  );
  if (output === '') {
    return [];
  }
  const messages = lintReportSchema.parse(JSON.parse(output)).flatMap((file) => file.messages);
  return messages.map((found) => ({
    code: found.ruleId ?? 'syntax',
    message: found.message,
    range: readRange(found),
    severity: DiagnosticSeverity.Error,
    source: 'bun lint',
  }));
}

function describeFormat(before: string, after: string): string {
  return after.trimEnd() === `${before.trimEnd()};`
    ? 'Missing semicolon.'
    : `Wrong format. "bun fmt" writes:\n${after.trimEnd()}`;
}

async function findFormatErrors(path: string, text: string): Promise<Diagnostic[]> {
  const formatted = await runBun(['fmt', '--no-script', '--stdin-filepath', path], text);
  // The formatter prints nothing when the text does not parse. The linter reports that.
  if (formatted === '') {
    return [];
  }
  const parts = diffLines(text, formatted);
  const errors: Diagnostic[] = [];
  let line = 0;
  for (const [index, part] of parts.entries()) {
    const next = parts[index + 1];
    const before = part.added ? '' : part.value;
    if (part.removed) {
      const lines = before.trimEnd().split('\n');
      errors.push({
        message: describeFormat(before, next?.added === true ? next.value : ''),
        range: {
          end: { character: lines.at(-1)?.length ?? 0, line: line + lines.length - 1 },
          start: { character: 0, line },
        },
        severity: DiagnosticSeverity.Error,
        source: 'bun fmt',
      });
    }
    line += part.added ? 0 : part.count;
  }
  return errors;
}

const connection = createConnection(ProposedFeatures.all, process.stdin, process.stdout);
const documents = new TextDocuments(TextDocument);

async function check(document: TextDocument): Promise<void> {
  const { uri, version } = document;
  const isOld = (): boolean => documents.get(uri)?.version !== version;
  await Bun.sleep(typingPauseMs);
  if (isOld() || !uri.startsWith('file:')) {
    return;
  }
  const path = Bun.fileURLToPath(uri);
  const text = document.getText();
  try {
    const found = await Promise.all([findFormatErrors(path, text), findLintErrors(path, text)]);
    if (!isOld()) {
      await connection.sendDiagnostics({ diagnostics: found.flat(), uri, version });
    }
  } catch (error) {
    connection.console.error(String(error));
  }
}

connection.onInitialize(() => ({
  capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental },
}));
documents.onDidChangeContent(({ document }) => {
  void check(document);
});
documents.listen(connection);
connection.listen();
