import type { OptimizedBuffer } from '@opentui/core';

import { strengthOf } from './look.ts';
import type { Look } from './look.ts';
import type { Theme } from './theme.ts';

type Cells = Parameters<Parameters<OptimizedBuffer['withBuffers']>[0]>[0];

const CHANNELS = 4;
const COLORS = 3;
const SPACE = 32;
const BOLD_STEP = 2;
const HALF_BLOCKS = new Set(['▀', '▄'].map((char) => char.codePointAt(0)));

const VIGNETTE = { dark: 0.2, light: 0.07, max: 0.75 } as const;
/** The vignette starts here, on the way from the middle to a corner. */
const CLEAR_PART = 0.45;
/** The distance of an edge from the middle is half of this. */
const VIGNETTE_SHAPE = { height: 1.5, width: 1.6 } as const;
const HALF = 0.5;

const BLOOM = 0.1;
const GLOW = { columns: 16, power: 3, rows: 7, spread: 0.12 } as const;

/** Vignette and bloom. They change the finished picture, so no other part knows them. */
export function applyEffects(buffer: OptimizedBuffer, look: Look, theme: Theme): void {
  const vignette = strengthOf(look.effects.vignette) * VIGNETTE[theme.isLight ? 'light' : 'dark'];
  const bloom = strengthOf(look.effects.bloom) * BLOOM;
  if (vignette === 0 && bloom === 0) {
    return;
  }
  buffer.withBuffers((cells) => {
    if (vignette > 0) {
      darkenEdges(cells, vignette);
    }
    if (bloom > 0) {
      shine(cells, theme, bloom);
    }
  });
}

/** Darker edges keep the eye in the middle. */
function darkenEdges({ bg, char, fg, height, width }: Cells, strength: number): void {
  for (let index = 0; index < width * height; index += 1) {
    const across = ((index % width) / (width - 1) - HALF) * VIGNETTE_SHAPE.width;
    const down = (Math.floor(index / width) / (height - 1) - HALF) * VIGNETTE_SHAPE.height;
    const distance = Math.hypot(across, down);
    const dark = Math.min(VIGNETTE.max, Math.max(0, distance - CLEAR_PART) * strength);
    if (dark > 0) {
      scale(bg, index, 1 - dark);
      if (HALF_BLOCKS.has(char[index])) {
        scale(fg, index, 1 - dark);
      }
    }
  }
}

function scale(colors: Uint16Array, index: number, factor: number): void {
  for (let channel = index * CHANNELS; channel < index * CHANNELS + COLORS; channel += 1) {
    colors[channel] = Math.round((colors[channel] ?? 0) * factor);
  }
}

/** Bold text in the color of a question or a failure shines on the cells around it. */
function shine(cells: Cells, { colors }: Theme, strength: number): void {
  const { bg, height, width } = cells;
  const light = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    if (isGlowing(cells, index, colors.asks)) {
      spread(light, index, cells);
    }
  }
  for (const [index, amount] of light.entries()) {
    if (amount > 0) {
      const part = (1 - Math.exp(-amount * GLOW.spread)) * strength;
      for (const [channel, value] of colors.asks.entries()) {
        const at = index * CHANNELS + channel;
        const before = bg[at] ?? 0;
        bg[at] = Math.round(before + (value - before) * part);
      }
    }
  }
}

function isGlowing(
  { attributes, char, fg }: Cells,
  index: number,
  color: Theme['ground'],
): boolean {
  // Bold is the lowest bit of the attributes.
  const isBold = (attributes[index] ?? 0) % BOLD_STEP === 1;
  return (
    isBold &&
    char[index] !== SPACE &&
    color.every((value, channel) => fg[index * CHANNELS + channel] === value)
  );
}

function spread(light: Float32Array, index: number, { height, width }: Cells): void {
  const column = index % width;
  const row = Math.floor(index / width);
  const lastRow = Math.min(height - 1, row + GLOW.rows);
  const lastColumn = Math.min(width - 1, column + GLOW.columns);
  for (let down = Math.max(0, row - GLOW.rows); down <= lastRow; down += 1) {
    for (let across = Math.max(0, column - GLOW.columns); across <= lastColumn; across += 1) {
      const distance = Math.hypot((across - column) / GLOW.columns, (down - row) / GLOW.rows);
      const at = down * width + across;
      light[at] = (light[at] ?? 0) + Math.max(0, 1 - distance) ** GLOW.power;
    }
  }
}
