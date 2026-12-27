import { Renderable } from '@opentui/core';
import type { OptimizedBuffer, RenderContext } from '@opentui/core';
import type { Piece } from '@udon/events';

import { Brush } from './brush.ts';
import { describePieces } from './fleet-pieces.ts';
import type { FleetRow } from './fleet-words.ts';
import { STRENGTH } from './theme.ts';
import type { Theme } from './theme.ts';

const GROUND = 0.05;
const PADDING = 2;
/** The name, the files and an empty line. */
const HEAD = 3;
const TICKS_IN_BLINK = 8;
const HALF = 0.5;
const GAP = 2;

export interface FleetLiveState {
  readonly files: readonly string[];
  readonly now: number;
  readonly pieces: readonly Piece[];
  readonly row: FleetRow;
}

/** What one agent thinks, says and writes, while it does it. */
export class FleetLive extends Renderable {
  #theme: Theme;
  #state: FleetLiveState | undefined;

  public constructor(context: RenderContext, theme: Theme) {
    super(context, { flexGrow: 1, flexShrink: 1, height: '100%' });
    this.#theme = theme;
  }

  public show(state: FleetLiveState): void {
    this.#state = state;
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const ground = new Brush(buffer, this.#theme, {
      column: this.screenX,
      height: this.height,
      row: this.screenY,
      width: this.width,
    });
    ground.tint({ column: 0, height: this.height, row: 0, width: this.width }, GROUND);
    const brush = ground.cut({
      column: PADDING,
      height: this.height - GAP,
      row: 1,
      width: this.width - PADDING - PADDING,
    });
    if (this.#state !== undefined) {
      drawHead(brush, this.#state);
      drawPieces(
        brush.cut({ column: 0, height: brush.height - HEAD, row: HEAD, width: brush.width }),
        this.#state,
      );
    }
  }
}

function drawHead(brush: Brush, { files, row }: FleetLiveState): void {
  const { hint, name, role, sign } = row;
  const after = brush.write([0, 0], `${sign} `, { isBold: true, role });
  brush.write([after, 0], name, { isBold: true });
  brush.write([brush.width - hint.length, 0], hint, { strength: STRENGTH.faint });
  brush.write([GAP, 1], files.join('  '), { strength: STRENGTH.faint });
}

function drawPieces(brush: Brush, { now, pieces }: FleetLiveState): void {
  const lines = describePieces(pieces, brush);
  const last = pieces.at(-1);
  const isWriting = last?.isOpen === true && last.kind !== 'developer';
  for (const [index, { paint, text }] of lines.entries()) {
    const end = brush.write([0, index], text, paint);
    const isLast = isWriting && index === lines.length - 1;
    if (isLast && now % TICKS_IN_BLINK < TICKS_IN_BLINK * HALF) {
      brush.write([end, index], '▌', { role: 'works' });
    }
  }
}
