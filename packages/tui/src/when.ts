const DAYS_IN_WEEK = 7;
const MS_IN_DAY = 86_400_000;

export interface Age {
  /** The name for all things of that time. */
  readonly group: string;
  /** What the group does not say already. */
  readonly time: string;
}

/** Says when something was, as people do. */
export function describeAge(date: Date, now: Date): Age {
  // A day can have 23 or 25 hours.
  const days = Math.round((startOf(now) - startOf(date)) / MS_IN_DAY);
  const clock = format(date, { timeStyle: 'short' });
  if (days <= 0) {
    return { group: 'Today', time: clock };
  }
  if (days === 1) {
    return { group: 'Yesterday', time: clock };
  }
  return days < DAYS_IN_WEEK
    ? { group: 'This week', time: `${format(date, { weekday: 'short' })} ${clock}` }
    : { group: 'Before', time: format(date, { dateStyle: 'medium' }) };
}

function startOf(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function format(date: Date, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, options).format(date);
}
