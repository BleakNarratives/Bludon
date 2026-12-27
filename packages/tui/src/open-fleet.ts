import type { CommandHost } from './command-host.ts';
import { FleetPanel } from './fleet-panel.ts';

/** The fleets that opened their view by themselves. The developer can close it. */
export class FleetOpener {
  #seen = 0;

  /** Shows a fleet as soon as it starts, when nothing else is open. */
  public follow(host: CommandHost, isFree: boolean): void {
    const { fleet } = host.talk.transcript.facts;
    if (fleet === undefined || fleet.startedAt === this.#seen) {
      return;
    }
    this.#seen = fleet.startedAt;
    if (isFree && fleet.endedAt === null) {
      openFleet(host);
    }
  }
}

export function openFleet(host: CommandHost): void {
  if (host.talk.transcript.facts.fleet === undefined) {
    host.view.tell('write /fleet and what you want, or /fleet setup for its rules');
    return;
  }
  host.open(new FleetPanel(host));
}
