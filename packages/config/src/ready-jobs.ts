import codeReview from './ready-code-review.md' with { type: 'text' };
import securityAudit from './ready-security-audit.md' with { type: 'text' };

/** The instructions that come with Udon. `ready-licenses.md` says where they are from. */
const READY = { 'code-review': codeReview, 'security-audit': securityAudit } as const;

export const READY_NAMES = ['code-review', 'security-audit'] as const;

export type ReadyName = (typeof READY_NAMES)[number];

/** The task of a job. What the project says itself comes last and counts more. */
export function writeReadyTask(name: ReadyName, own: string | undefined): string {
  return own === undefined
    ? READY[name].trim()
    : `${READY[name].trim()}\n\nThe project says also this, and it wins over the text above:\n\n${own}`;
}
