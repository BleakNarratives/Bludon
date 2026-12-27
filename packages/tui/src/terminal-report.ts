import type { CliRenderer, ProgramStatus } from '@opentui/core';

import { Notices } from './notices.ts';
import type { Panel } from './panel.ts';
import type { Talk } from './talk.ts';
import { TextPanel } from './text-panel.ts';
import { cut, toLine } from './text.ts';

const APP = 'udon';
const TITLE_LENGTH = 60;
const ENDS = { aborted: 'idle', done: 'done', failed: 'error' } as const;

/**
 * Tells the terminal the name of the session, what Udon does, and which command opens the session
 * again. The last two are open protocols: https://www.superlogical.com/rex/docs/build/program-status.md (OSC 7501) and
 * https://www.superlogical.com/rex/docs/build/program-resume.md (OSC 7577).
 */
export class TerminalReport {
  readonly #notices: Notices;
  readonly #renderer: CliRenderer;
  /** The session that worked on this screen. The end of older work is no news. */
  #worked: Talk | undefined;
  #status = '';
  #session: string | undefined;
  #title = '';

  public constructor(renderer: CliRenderer) {
    this.#renderer = renderer;
    this.#notices = new Notices(renderer);
  }

  /** Reports only what is new. What the terminal did not take yet goes with the next tick. */
  public tick(talk: Talk, panel: Panel | undefined, notifies: boolean): void {
    const status = this.#describe(talk, panel);
    const name = nameTalk(talk);
    this.#reportStatus(status);
    this.#reportSession(talk.sessionId);
    this.#showTitle(name);
    if (notifies) {
      this.#notices.tick(status, name);
    }
  }

  /**
   * The developer leaves. A closed terminal gets nothing, because it can open the session again.
   * OpenTUI takes the title back itself.
   */
  public clear(): void {
    this.#reportStatus({ state: 'clear' });
    this.#reportSession();
  }

  #describe(talk: Talk, panel: Panel | undefined): ProgramStatus {
    if (talk.isWorking) {
      this.#worked = talk;
    }
    if (panel?.isAsking === true) {
      return { app: APP, kind: nameQuestion(panel), state: 'blocked' };
    }
    if (talk.isWorking || talk.opening !== undefined) {
      return { app: APP, state: 'working' };
    }
    if (talk.transcript.isFlowPaused) {
      return { app: APP, kind: 'permission', state: 'blocked' };
    }
    const { lastOutcome } = talk.transcript;
    const isNews = this.#worked === talk && lastOutcome !== undefined;
    return { app: APP, state: isNews ? ENDS[lastOutcome] : 'idle' };
  }

  #reportStatus(status: ProgramStatus): void {
    // Only a terminal that knows the protocol answers the question of OpenTUI at the start.
    if (this.#renderer.capabilities?.program_status !== true) {
      return;
    }
    const text = JSON.stringify(status);
    if (text !== this.#status && this.#renderer.setProgramStatus(status)) {
      this.#status = text;
    }
  }

  /** OpenTUI sends this only to a terminal that gave Udon a token for it. */
  #reportSession(id?: string): void {
    if (id === this.#session) {
      return;
    }
    const isSent =
      id === undefined
        ? this.#renderer.clearProgramResume()
        : this.#renderer.setProgramResume({ argv: ['udon', '--resume', id] });
    if (isSent) {
      this.#session = id;
    }
  }

  #showTitle(title: string): void {
    if (title !== this.#title) {
      this.#renderer.setTerminalTitle(title);
      this.#title = title;
    }
  }
}

/** The same name as in the list of the sessions. */
function nameTalk({ name, transcript }: Talk): string {
  const first = transcript.items.find((item) => item.kind === 'message');
  return cut(name.text || toLine(first?.text ?? '') || 'Udon', TITLE_LENGTH);
}

function nameQuestion(panel: Panel): 'auth' | 'permission' | 'question' {
  if (panel.isSecret === true) {
    return 'auth';
  }
  return panel instanceof TextPanel ? 'permission' : 'question';
}
