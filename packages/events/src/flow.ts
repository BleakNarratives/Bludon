import { z } from 'zod';

const job = z.strictObject({
  name: z.string(),
  /** What this job found wrong in the work of others, and what is still open. */
  problems: z.array(z.string()),
  /** What the agent of the job said at its end. Empty before that. */
  report: z.string(),
  /** `waits` ended and needs the yes of the developer. `stopped` did not end. */
  state: z.enum(['done', 'next', 'now', 'stopped', 'waits']),
});

export const flow = z.strictObject({
  /** Nothing comes any more. The developer can end a flow before its last job. */
  isEnded: z.boolean(),
  jobs: z.array(job),
  /** What the developer asked for. */
  request: z.string(),
});

export type FlowJob = Readonly<z.infer<typeof job>>;
/** The jobs that do one request, one after the other. */
export type Flow = Readonly<z.infer<typeof flow>>;

/** The job for which the flow stands still, until the developer lets it go on. */
export function findPaused({ isEnded, jobs }: Flow): FlowJob | undefined {
  return isEnded ? undefined : jobs.find(({ state }) => state === 'stopped' || state === 'waits');
}

/** Says for a person that the flow needs their yes. Reads the last `flow` event. */
export function describePause(
  events: readonly ({ readonly flow: Flow; readonly type: 'flow' } | { readonly type: string })[],
): string | undefined {
  const last = events.findLast((event) => 'flow' in event);
  const paused = last === undefined ? undefined : findPaused(last.flow);
  if (paused?.state !== 'waits') {
    return undefined;
  }
  return paused.problems.length === 0
    ? `"${paused.name}" is ready and waits for your yes.`
    : `"${paused.name}" still finds problems and waits for you.`;
}
