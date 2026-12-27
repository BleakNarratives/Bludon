import { createTools } from './commands.ts';
import type { ToolOptions } from './commands.ts';
import { addDecisions } from './decision-tool.ts';
import type { Decisions } from './decisions.ts';
import type { Findings } from './findings.ts';
import { Memories } from './memories.ts';
import { createMemoryTools } from './memory-tools.ts';
import type { PiOptions } from './pi.ts';
import { Readers } from './readers.ts';
import { createRoomRulesTool } from './room-setup.ts';
import type { SaveRoom } from './room-setup.ts';
import { createSearchTool } from './search-tool.ts';

/** The agent of a session keeps what it reads, so it gets less at once than a reader. */
const MAX_SEARCH_CHARS = 24_000;

/** What an agent needs that writes a part of a room. */
export type WriterWork = Pick<
  PiOptions,
  'home' | 'mayGoOn' | 'permission' | 'project' | 'providers' | 'repo'
> &
  ToolOptions;

export interface AgentDesk {
  readonly decisions: Decisions;
  readonly findings: Findings;
  readonly saveRoom: SaveRoom;
}

export interface AgentTools {
  /** What stays for later sessions. */
  readonly memories: Memories;
  /** The cheap agents that look something up for the agent. */
  readonly readers: Readers;
  readonly tools: ReturnType<typeof addDecisions>;
}

/** The tools of the place of a session, and those with which its agent talks to the developer. */
export function createAgentTools(
  work: WriterWork,
  { decisions, findings, saveRoom }: AgentDesk,
): AgentTools {
  const memories = new Memories({ ...work, decisions });
  const readers = new Readers(work);
  const tools = [
    ...addDecisions(createTools(work), decisions, work.place),
    findings.tool,
    readers.tool,
    createSearchTool(work.place, MAX_SEARCH_CHARS),
    createRoomRulesTool(saveRoom),
    ...createMemoryTools(memories),
  ];
  return { memories, readers, tools };
}
