import type { CommandHost } from './command-host.ts';
import { RoomPanel } from './room-panel.ts';

/** The rooms that opened their view by themselves. The developer can close it. */
export class RoomOpener {
  #seen = 0;

  /** Shows a room as soon as it starts, when nothing else is open. */
  public follow(host: CommandHost, isFree: boolean): void {
    const { room } = host.talk.transcript.facts;
    if (room === undefined || room.startedAt === this.#seen) {
      return;
    }
    this.#seen = room.startedAt;
    if (isFree && room.endedAt === null) {
      openRoom(host);
    }
  }
}

export function openRoom(host: CommandHost): void {
  if (host.talk.transcript.facts.room === undefined) {
    host.view.tell('write /room and what you want, or /room setup for its rules');
    return;
  }
  host.open(new RoomPanel(host));
}
