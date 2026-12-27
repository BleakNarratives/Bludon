import { appendFile } from 'node:fs/promises';

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

/** A real service for the tests: a list of tasks in the file that the first argument names. */
const file = process.argv.at(-1) ?? '';
const server = new McpServer({ name: 'tasks', version: '1.0.0' });

server.registerTool(
  'list_tasks',
  { annotations: { readOnlyHint: true }, description: 'Lists the open tasks of the team' },
  async () => {
    const list = Bun.file(file);
    const text = (await list.exists()) ? await list.text() : 'no tasks';
    return { content: [{ text, type: 'text' }] };
  },
);
server.registerTool(
  'create_task',
  { description: 'Creates a task for the team', inputSchema: { title: z.string() } },
  async ({ title }) => {
    await appendFile(file, `${title}\n`);
    return { content: [{ text: `created ${title}`, type: 'text' }] };
  },
);
void server.connect(new StdioServerTransport());
