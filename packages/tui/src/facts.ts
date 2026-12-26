import { clean } from '@udon/events';
import type { Check, Decision, Flow, Room, SideNote, UdonEvent } from '@udon/events';

/** What the status labels show. A part is missing until somebody names it. */
export interface Facts {
  /** The session does not work in the folder of the developer. */
  readonly isCopy?: boolean;
  readonly model?: { readonly id: string; readonly name: string };
  /** The model that answers now, with its account. Missing when it is the chosen one. */
  readonly answers?: string | undefined;
  /** Null when the session works in the folder of the developer. */
  readonly sandbox?: string | null;
  readonly contextPercent?: number;
  readonly sessionPercent?: number | undefined;
  readonly weekPercent?: number | undefined;
  /** The last check in a clean sandbox. */
  readonly check?: Check;
  /** What the agent decided without the developer. */
  readonly decisions?: readonly Decision[];
  /** The jobs that do one request, and how far they are. */
  readonly flow?: Flow;
  /** The agents that do one request at the same moment. */
  readonly room?: Room;
  /** What the developer may have missed, and has not opened yet. */
  readonly sideNote?: SideNote | undefined;
}

type FactEvent = Extract<
  UdonEvent,
  {
    type:
      | 'check'
      | 'context'
      | 'decisions'
      | 'flow'
      | 'job_started'
      | 'limits'
      | 'model_used'
      | 'room'
      | 'session_opened'
      | 'side_note_closed'
      | 'side_note'
      | 'watch_note';
  }
>;

export function readFacts(event: FactEvent): Facts {
  switch (event.type) {
    case 'session_opened': {
      return {
        isCopy: event.isCopy,
        model: { id: event.model, name: event.modelName },
        sandbox: event.sandbox,
      };
    }
    case 'model_used': {
      return {
        answers: event.account === null ? event.name : `${event.name} · ${event.account}`,
        // They belong to the account before.
        sessionPercent: undefined,
        weekPercent: undefined,
      };
    }
    case 'check': {
      return { check: event.check };
    }
    case 'context': {
      return event.percent === null ? {} : { contextPercent: event.percent };
    }
    case 'decisions': {
      return { decisions: event.decisions };
    }
    case 'flow': {
      return { flow: event.flow };
    }
    case 'room': {
      return { room: cleanRoom(event.room) };
    }
    case 'side_note':
    case 'side_note_closed': {
      return { sideNote: event.type === 'side_note' ? event.note : undefined };
    }
    case 'job_started':
    case 'watch_note': {
      return {};
    }
    case 'limits': {
      const { sessionPercent, weekPercent } = event;
      return {
        ...(sessionPercent !== undefined && { sessionPercent }),
        ...(weekPercent !== undefined && { weekPercent }),
      };
    }
  }
}

/** Models write these texts, and none of them may control the terminal. */
function cleanRoom(room: Room): Room {
  return {
    ...room,
    checks: room.checks.map((check) => ({
      lookFor: clean(check.lookFor),
      name: clean(check.name),
      parts: check.parts.map((part) => clean(part)),
      problem: clean(check.problem),
    })),
    findings: room.findings.map((finding) => ({
      ...finding,
      check: clean(finding.check),
      part: clean(finding.part),
      text: clean(finding.text),
    })),
    parts: room.parts.map((part) => ({
      ...part,
      files: part.files.map((file) => clean(file)),
      name: clean(part.name),
      problem: clean(part.problem),
    })),
    request: clean(room.request),
  };
}
