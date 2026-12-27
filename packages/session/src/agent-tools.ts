import { createTools } from './commands.ts';
import type { ToolOptions } from './commands.ts';
import { addDecisions } from './decision-tool.ts';
import type { Decisions } from './decisions.ts';
import type { Findings } from './findings.ts';
import { openMemories } from './memory-tools.ts';
import type { MemoryMode, OpenedMemories } from './memory-tools.ts';
import { Outside } from './outside.ts';
import type { Abilities } from './outside.ts';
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
  readonly abilities: Abilities | undefined;
  readonly decisions: Decisions;
  readonly findings: Findings;
  readonly memory: MemoryMode | undefined;
  readonly saveRoom: SaveRoom;
}

export interface AgentTools extends Pick<OpenedMemories, 'memories'> {
  /** The web, a browser and the computer. It closes what the agent opened there. */
  readonly outside: Outside;
  /** The cheap agents that look something up for the agent. */
  readonly readers: Readers;
  readonly tools: ReturnType<typeof addDecisions>;
}

/** The tools of the place of a session, and those with which its agent talks to the developer. */
export function createAgentTools(
  work: WriterWork,
  { abilities, decisions, findings, memory = 'auto', saveRoom }: AgentDesk,
): AgentTools {
  const { memories, tools: memoryTools } = openMemories({ ...work, decisions, mode: memory });
  const outside = new Outside(work, abilities);
  const readers = new Readers(work);
  const tools = [
    ...addDecisions(createTools(work), decisions, work.place),
    findings.tool,
    readers.tool,
    createSearchTool(work.place, MAX_SEARCH_CHARS),
    createRoomRulesTool(saveRoom),
    ...memoryTools,
    ...outside.tools,
  ];
  return { memories, outside, readers, tools };
}
