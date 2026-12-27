import type { defineTool } from '@earendil-works/pi-coding-agent';

import { FleetDoor } from './fleet-door.ts';
import type { FleetDoorOptions } from './fleet-door.ts';
import { createFleetRulesTool } from './fleet-setup.ts';
import type { SaveFleet } from './fleet-setup.ts';

export interface FleetDesk extends FleetDoorOptions {
  readonly save: SaveFleet;
}

export interface FleetTools {
  /** Here the agent asks for a fleet. */
  readonly door: FleetDoor;
  readonly tools: readonly ReturnType<typeof defineTool>[];
}

/** What the agent of the chat can do about fleets: ask for one, and propose their rules. */
export function openFleetTools({ save, ...options }: FleetDesk): FleetTools {
  const door = new FleetDoor(options);
  return { door, tools: [createFleetRulesTool(save), ...door.tools] };
}
