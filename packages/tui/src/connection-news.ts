import type { UdonEvent } from '@udon/events';

import type { ConnectionEvents } from './connection.ts';
import type { Transcript } from './transcript.ts';

/** Shows what comes from the session, also after its server was away. */
export function createNews(
  transcript: Transcript,
  onChange: () => void,
  hear: (event: UdonEvent) => void,
): Pick<ConnectionEvents, 'onEvent' | 'onServer'> {
  return {
    onEvent: (event) => {
      hear(event);
      onChange();
    },
    onServer: {
      onBack: (events, startsOver) => {
        if (startsOver) {
          transcript.startOver();
        }
        for (const event of events) {
          hear(event);
        }
        transcript.note('The server is there again.');
        onChange();
      },
      onLost: () => {
        transcript.note(
          'The connection to the server is lost. The work goes on there, and Udon connects again.',
          true,
        );
        onChange();
      },
      onRefused: (reason) => {
        transcript.note(reason, true);
        onChange();
      },
    },
  };
}
