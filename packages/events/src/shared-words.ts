/** The tool of a command that the developer ran, and not an agent. */
export const OWN_COMMAND = '!';

/** What Udon tells a developer who looks somewhere else. Nothing else is in it, because others can see it. */
export const NOTICES = {
  blocked: 'Udon waits for you',
  done: 'Udon is done',
  error: 'Udon stopped with a problem',
} as const;

export type NoticeState = keyof typeof NOTICES;
