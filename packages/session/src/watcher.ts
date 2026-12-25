import type { AgentSession } from '@earendil-works/pi-coding-agent';
import { readSideNote } from '@udon/events';
import type { Outcome, SideNote, UdonEvent } from '@udon/events';
import type { JobRecord, SessionRow } from '@udon/workspace';

import { findSideNote } from './side-note.ts';

/** A long turn gets a look after so many steps. */
const STEPS_BETWEEN = 10;
/** A shorter turn has little that the developer can miss. */
const MIN_STEPS = 3;
/** The developer wrote so many messages and did not open the note, so it goes. */
const MESSAGES_TO_IGNORE = 2;
const MAX_SKIPS = 16;
const EARLIER_NOTES = 50;

export interface WatcherOptions {
  readonly isOn: boolean;
  readonly onEvent: (event: UdonEvent) => void;
  readonly record: Pick<JobRecord, 'addReadNote' | 'findNote' | 'readNotes' | 'saveNote'>;
  readonly row: Pick<SessionRow, 'id' | 'repo'>;
}

/** Looks at the work of the agent from the side, and tells the developer what they may have missed. */
export class Watcher {
  readonly #pi: AgentSession;
  readonly #options: WatcherOptions;
  readonly #closing = new AbortController();
  readonly #stopListening: () => void;
  /** The titles of this session. The developer did not open all of them. */
  readonly #titles: string[] = [];
  #note: SideNote | undefined;
  #messagesSince = 0;
  #steps = 0;
  #isLooking = false;
  /** One note for each turn is enough. */
  #hasTold = false;
  /** So many looks do not happen. */
  #skips = 0;
  #nextSkips = 1;

  public constructor(pi: AgentSession, options: WatcherOptions) {
    this.#pi = pi;
    this.#options = options;
    const { record, row } = options;
    this.#note = readSideNote(record.findNote(row.id) ?? 'null');
    this.#stopListening = pi.subscribe((event) => {
      if (event.type === 'turn_end' && event.toolResults.length > 0) {
        this.#steps += 1;
        if (this.#steps >= STEPS_BETWEEN) {
          void this.#look(true);
        }
      }
    });
  }

  /** The note that waits since the last time. */
  public get history(): readonly UdonEvent[] {
    return this.#note === undefined ? [] : [{ note: this.#note, type: 'side_note' }];
  }

  /** The developer sent a message. */
  public startTurn(): void {
    this.#hasTold = false;
    this.#steps = 0;
    if (this.#note === undefined) {
      return;
    }
    this.#messagesSince += 1;
    if (this.#messagesSince >= MESSAGES_TO_IGNORE) {
      // Each note that nobody opens doubles the wait for the next one.
      this.#skips = this.#nextSkips;
      this.#nextSkips = Math.min(this.#nextSkips + this.#nextSkips, MAX_SKIPS);
      this.#close();
    }
  }

  public endTurn(outcome: Outcome): void {
    if (outcome === 'done' && this.#steps >= MIN_STEPS) {
      void this.#look(false);
    }
  }

  /** The developer opened the note. */
  public readonly read = (): void => {
    if (this.#note !== undefined) {
      const { record, row } = this.#options;
      record.addReadNote(row.repo, this.#note.title);
      this.#nextSkips = 1;
      this.#close();
    }
  };

  public readonly stop = (): void => {
    this.#stopListening();
    this.#closing.abort();
  };

  #close(): void {
    const { onEvent, record, row } = this.#options;
    this.#note = undefined;
    record.saveNote(row.id, null);
    onEvent({ type: 'side_note_closed' });
  }

  async #look(isWorking: boolean): Promise<void> {
    const { isOn, onEvent, record, row } = this.#options;
    if (!isOn || this.#isLooking || this.#hasTold || this.#note !== undefined) {
      return;
    }
    this.#steps = 0;
    if (this.#skips > 0) {
      this.#skips -= 1;
      return;
    }
    this.#isLooking = true;
    const { signal } = this.#closing;
    const earlier = [...record.readNotes(row.repo, EARLIER_NOTES), ...this.#titles];
    const note = await findSideNote(this.#pi, { earlier, isWorking, signal });
    this.#isLooking = false;
    if (note === undefined || signal.aborted) {
      return;
    }
    this.#note = note;
    this.#titles.push(note.title);
    this.#hasTold = true;
    this.#messagesSince = 0;
    record.saveNote(row.id, JSON.stringify(note));
    onEvent({ note, type: 'side_note' });
  }
}
