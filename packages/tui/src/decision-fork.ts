import type { Decision } from '@udon/events';

import { kindOf } from './actions.ts';
import type { Brush, Paint } from './brush.ts';
import { describeState } from './decision-words.ts';
import { drawSpinner } from './text.ts';
import { STRENGTH } from './theme.ts';

const STEM = 9;
const ARM = 9;
const REACH = ARM + 1;
const WAY_HEIGHT = 2;
const HALF = 0.5;
const PAIR = 2;
const TOP = 3;
const LABEL_WIDTH = 11;
const PADDING = 2;
const CHOSEN = 0.13;
const GROUND = 0.05;
const LIGHT = { length: 3, pause: 12 } as const;
const ON: Paint = { role: 'accent' };
const OFF: Paint = { strength: 0.35 };

export interface ForkState {
  readonly now: number;
  /** The way under the cursor. */
  readonly way: number;
}

/**
 * The way that the agent went is thick and bright. The other ways are thin. Says if all lines of the
 * change fit.
 */
export function drawFork(brush: Brush, decision: Decision, state: ForkState): boolean {
  const { reason, title, ways } = decision;
  const { height, width } = brush;
  brush.write([0, 0], title, { isBold: true });
  const lines = Bun.wrapAnsi(reason, width).split('\n');
  for (const [index, line] of lines.entries()) {
    brush.write([0, 1 + index], line, { strength: STRENGTH.quiet });
  }
  const top = TOP + lines.length - 1;
  const below = top + ways.length * WAY_HEIGHT;
  drawWays(brush.cut({ column: 0, height: below - top, row: top, width }), decision, state);
  return drawFacts(brush.cut({ column: 0, height, row: below, width }), decision, state.now);
}

function drawWays(brush: Brush, decision: Decision, { now, way }: ForkState): void {
  const { at, ways } = decision;
  const last = ways.length - 1;
  const fork = Math.round(last * WAY_HEIGHT * HALF);
  const lit = at * WAY_HEIGHT;
  for (let row = 0; row <= last * WAY_HEIGHT; row += 1) {
    const isOn = row >= Math.min(fork, lit) && row <= Math.max(fork, lit);
    brush.write([STEM, row], isOn ? '┃' : '│', isOn ? ON : OFF);
  }
  brush.write([0, fork], '━'.repeat(STEM), ON);
  brush.write([0, fork], '◆', { isBold: true, role: describeState(decision).role });
  for (const index of ways.keys()) {
    const corners = chooseCorners(index, last);
    drawWay(brush, decision, { corners, index, isHere: index === way });
  }
  brush.write([STEM, fork], chooseJoint(lit - fork, ways.length), ON);
  drawLight(brush, { fork, lit }, now);
}

type Corners = readonly [thin: string, thick: string];

function drawWay(
  brush: Brush,
  { at, state, ways }: Decision,
  {
    corners: [thin, thick],
    index,
    isHere,
  }: { readonly corners: Corners; readonly index: number; readonly isHere: boolean },
): void {
  const row = index * WAY_HEIGHT;
  const column = STEM + REACH;
  const isOn = index === at;
  if (isHere) {
    brush.tint({ column, height: 1, row, width: brush.width - column }, CHOSEN, 'info');
  }
  brush.write([STEM, row], (isOn ? thick : thin) + (isOn ? '━' : '─').repeat(ARM), isOn ? ON : OFF);
  const mark = isOn ? ON : { strength: STRENGTH.quiet };
  const left = brush.write([column + 1, row], isOn ? '● ' : '○ ', mark);
  const strength = isOn || isHere ? STRENGTH.full : STRENGTH.quiet;
  const end = brush.write([left, row], ways[index] ?? '', { isBold: isOn, strength });
  if (isOn) {
    brush.write([end + PADDING, row], state === 'yours' ? 'your way' : 'now', ON);
  }
}

/** Where the thick line leaves the stem. An odd number of ways has one right behind it. */
function chooseJoint(steps: number, count: number): string {
  if (steps === 0) {
    return '┿';
  }
  const isOdd = count % PAIR === 1;
  const [up, down] = isOdd ? ['╃', '╅'] : ['┩', '┪'];
  return steps < 0 ? up : down;
}

function chooseCorners(index: number, last: number): Corners {
  if (last === 0) {
    return ['─', '━'];
  }
  if (index === 0) {
    return ['╭', '┏'];
  }
  return index === last ? ['╰', '┗'] : ['├', '┣'];
}

/** A small light runs along the way that the work goes. */
function drawLight(
  brush: Brush,
  { fork, lit }: { readonly fork: number; readonly lit: number },
  now: number,
): void {
  const up = Math.abs(lit - fork);
  const head = now % (STEM + up + REACH + LIGHT.pause);
  for (let spot = Math.max(1, head - LIGHT.length + 1); spot <= head; spot += 1) {
    if (spot < STEM) {
      brush.write([spot, fork], '━', { isBold: true, role: 'works' });
    } else if (spot > STEM + up && spot < STEM + up + REACH) {
      brush.write([spot - up, lit], '━', { isBold: true, role: 'works' });
    }
  }
}

function drawFacts(brush: Brush, decision: Decision, now: number): boolean {
  const { files, lines, news, proof, state } = decision;
  const { role, text } = describeState(decision);
  let row = 0;
  const add = (name: string, value: string, paint: Paint = {}): void => {
    const wrapped = Bun.wrapAnsi(value, brush.width - LABEL_WIDTH).split('\n');
    for (const [index, line] of wrapped.entries()) {
      brush.write([0, row], index === 0 ? name : '', { strength: STRENGTH.faint });
      brush.write([LABEL_WIDTH, row], line, paint);
      row += 1;
    }
  };
  add('stands on', text, { role });
  if (proof !== '') {
    add('', proof, { strength: STRENGTH.quiet });
  }
  if (news !== '') {
    const mark = state === 'changes' ? `${drawSpinner(now)} ` : '';
    add(state === 'changes' ? 'works' : 'news', mark + news, {
      role: state === 'changes' ? 'works' : 'asks',
    });
  }
  if (files.length > 0) {
    add('changed', files.join(', '));
  }
  return drawLines(brush, row + 1, lines);
}

/**
 * People trust the change itself more than an explanation. They say yes to it, so a part that does
 * not fit is never left out without a word.
 */
function drawLines(brush: Brush, top: number, lines: readonly string[]): boolean {
  const rows = lines.flatMap((line) => {
    const kind = kindOf(line);
    const role = kind === 'added' ? 'ok' : 'asks';
    const paint: Paint = kind === 'other' ? { strength: STRENGTH.quiet } : { role };
    const wrapped = Bun.wrapAnsi(line, brush.width - PADDING, { hard: true, trim: false });
    return wrapped.split('\n').map((text) => ({ paint, text }));
  });
  const room = Math.max(0, brush.height - top);
  const shown = rows.length > room ? rows.slice(0, Math.max(0, room - 1)) : rows;
  brush.tint({ column: 0, height: shown.length, row: top, width: brush.width }, GROUND);
  for (const [index, { paint, text }] of shown.entries()) {
    brush.write([PADDING, top + index], text, paint);
  }
  if (shown.length < rows.length) {
    const more = `${rows.length - shown.length} more lines: make the window larger to see them`;
    brush.write([PADDING, Math.min(top + shown.length, brush.height - 1)], more, { role: 'asks' });
  }
  return shown.length === rows.length;
}
