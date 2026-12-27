import type { defineTool } from '@earendil-works/pi-coding-agent';

import { createCareTool } from './care-tool.ts';
import { FleetDoor } from './fleet-door.ts';
import type { FleetDoorOptions } from './fleet-door.ts';
import { createFleetRulesTool } from './fleet-setup.ts';
import type { ProjectFile } from './project-file.ts';

export interface FleetDesk extends FleetDoorOptions {
  readonly file: ProjectFile;
}

export interface FleetTools {
  /** Here the agent asks for a fleet. */
  readonly door: FleetDoor;
  readonly tools: readonly ReturnType<typeof defineTool>[];
}

/**
 * What the agent of the chat can do about the other agents: ask for a fleet, and propose the rules
 * of fleets and what the watchers look for.
 */
export function openFleetTools({ file, ...options }: FleetDesk): FleetTools {
  const door = new FleetDoor(options);
  return {
    door,
    tools: [
      createCareTool(async (cares, signal) => file.saveCares(cares, signal)),
      createFleetRulesTool(async (rules, signal) => file.saveFleet(rules, signal)),
      ...door.tools,
    ],
  };
}
