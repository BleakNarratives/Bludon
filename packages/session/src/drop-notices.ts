import { dropCheckNotice } from './check-notice.ts';
import { dropDecisionNotice } from './decision-notice.ts';
import { dropLeaveNotice } from './leave-project.ts';

/** Leaves out what Udon told the agent. The check goes first, because its output can hold the text that ends another notice. */
export function dropNotices(content: string): string {
  return dropDecisionNotice(dropLeaveNotice(dropCheckNotice(content)));
}
