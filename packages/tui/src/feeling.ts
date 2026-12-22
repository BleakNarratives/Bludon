import type { Feeling } from './face.ts';
import type { Transcript } from './transcript.ts';

/** Ticks since each thing happened. */
export interface Since {
  readonly tickle: number;
  readonly touch: number;
  readonly turnEnd: number;
}

const LAUGH_TICKS = 12;
const JOY_TICKS = 32;
/** About 40 seconds without a key or the mouse. */
const SLEEP_TICKS = 320;

export interface Situation {
  readonly since: Since;
  readonly isAsking: boolean;
  readonly isWorking: boolean;
  readonly transcript: Transcript;
}

/** What the face shows. */
export function chooseFeeling({ isAsking, isWorking, since, transcript }: Situation): Feeling {
  if (since.tickle < LAUGH_TICKS) {
    return 'laughs';
  }
  if (isAsking) {
    return 'asks';
  }
  if (isWorking) {
    const last = transcript.items.findLast((item) => item.kind === 'action');
    return last?.state === 'failed' && transcript.live === undefined ? 'sad' : 'works';
  }
  if (since.touch > SLEEP_TICKS) {
    return 'sleeps';
  }
  switch (transcript.lastOutcome) {
    case 'aborted': {
      return 'sleeps';
    }
    case 'failed': {
      return 'sad';
    }
    case 'done': {
      return since.turnEnd < JOY_TICKS ? 'laughs' : 'happy';
    }
    case undefined: {
      return transcript.items.some((item) => item.kind === 'note' && item.isProblem)
        ? 'sad'
        : 'calm';
    }
  }
}
