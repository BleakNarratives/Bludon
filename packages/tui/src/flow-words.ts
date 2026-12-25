import { findPaused } from '@udon/events';
import type { Flow, FlowJob } from '@udon/events';

import { toLine } from './text.ts';
import type { Span } from './text.ts';
import { inkOf, STRENGTH } from './theme.ts';
import type { Role, Theme } from './theme.ts';

const SIGNS = { done: '✓', next: '○', now: '▶', stopped: '■', waits: '?' } as const;
const ROLES = { done: 'ok', next: 'ink', now: 'works', stopped: 'asks', waits: 'asks' } as const;

export function describeJob({ state }: FlowJob): { readonly role: Role; readonly sign: string } {
  return { role: ROLES[state], sign: SIGNS[state] };
}

/** What is done, what runs now and what comes next, in one line. */
export function drawRoad({ jobs }: Flow, theme: Theme): readonly Span[] {
  return jobs.flatMap((job, index) => {
    const { role, sign } = describeJob(job);
    const isOpen = job.state === 'next';
    return [
      { color: inkOf(theme, STRENGTH.faint), text: index === 0 ? '' : '  ─  ' },
      {
        color: inkOf(theme, isOpen ? STRENGTH.faint : STRENGTH.full, role),
        isBold: !isOpen,
        text: `${sign} `,
      },
      { color: inkOf(theme, isOpen ? STRENGTH.quiet : STRENGTH.full), text: job.name },
    ];
  });
}

/** What the flow needs from the developer, or how it ended. */
export function describeStand(flow: Flow): string {
  const paused = findPaused(flow);
  if (paused === undefined) {
    return flow.jobs.every(({ state }) => state === 'done') ? 'All jobs are done.' : 'It ended.';
  }
  return paused.state === 'waits'
    ? `"${paused.name}" is ready. Nothing goes on without your yes.`
    : `"${paused.name}" stopped before its end.`;
}

/** The text of the label under the message box. */
export function nameFlow(flow: Flow): { readonly role: Role; readonly text: string } | undefined {
  const at = flow.jobs.findIndex(({ state }) => state !== 'done');
  const job = flow.jobs[at];
  if (flow.isEnded || job === undefined) {
    return undefined;
  }
  const { role, sign } = describeJob(job);
  return { role, text: `${sign} flow ${at + 1}/${flow.jobs.length} ${toLine(job.name)}` };
}
