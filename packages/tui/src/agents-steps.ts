import type { KeyEvent } from '@opentui/core';

import { isBusy } from './agents-rows.ts';
import type { EarlierSession } from './backend.ts';
import type { CommandHost } from './command-host.ts';
import { Deletion } from './deletion.ts';
import { cut, toLine } from './text.ts';

const TITLE_LENGTH = 40;

export interface AgentsStepsEvents {
  /** The question took the place of the list, so it has to open again. */
  readonly onAnswered: (news: string) => void;
  readonly onChanged: () => Promise<void>;
  readonly tell: (text: string) => void;
}

/** What the developer does with the chosen agent of the list. */
export class AgentsSteps {
  readonly #host: CommandHost;
  readonly #events: AgentsStepsEvents;
  readonly #deletion: Deletion;

  public constructor(host: CommandHost, events: AgentsStepsEvents) {
    this.#host = host;
    this.#events = events;
    this.#deletion = new Deletion(host, { onDeleted: events.onChanged, tell: events.tell });
  }

  /** Gives false when it does not use the key. */
  public press({ ctrl, name }: KeyEvent, session: EarlierSession | undefined): boolean {
    if (ctrl && name === 'x') {
      this.#deletion.press(session);
      return true;
    }
    this.#deletion.forget();
    if (ctrl && name === 's') {
      void this.#stop(session);
      return true;
    }
    // Ctrl+r says yes to the question, so a key that is held must not open it too.
    if (ctrl && name === 'o') {
      void this.#answer(session);
      return true;
    }
    return false;
  }

  /** The session stays in the list. */
  async #stop(session: EarlierSession | undefined): Promise<void> {
    const { onChanged, tell } = this.#events;
    const { backend, talk } = this.#host;
    if (session === undefined || !isBusy(session)) {
      return;
    }
    if (session.id === talk.sessionId) {
      tell('This one is open here. Esc goes back to it, and esc stops it there.');
      return;
    }
    tell(`Stops "${cut(toLine(session.title), TITLE_LENGTH)}"`);
    let problem = '';
    try {
      await backend.stopAway(session.id);
    } catch (error) {
      problem = `Not stopped: ${error instanceof Error ? error.message : String(error)}`;
    }
    await onChanged();
    tell(problem);
  }

  /** Shows the whole question, as the chat of the agent does. */
  async #answer(session: EarlierSession | undefined): Promise<void> {
    const { onAnswered, tell } = this.#events;
    const { backend, panels } = this.#host;
    if (session?.question === undefined) {
      return;
    }
    if (panels.questions.isOpen) {
      tell('The session behind this list asks too. Esc shows its question first.');
      return;
    }
    const { id, question } = session;
    const isYes = await panels.questions.askAway(question);
    const isTaken = await backend.answerAway(id, question.id, isYes);
    onAnswered(isTaken ? '' : 'This question was gone, so your answer changed nothing.');
  }
}
