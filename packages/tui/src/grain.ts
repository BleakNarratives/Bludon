import { promisify } from 'node:util';
import { deflate } from 'node:zlib';

import type { CliRenderer } from '@opentui/core';

// The Kitty graphics protocol: https://sw.kovidgoyal.net/kitty/graphics-protocol/
// OpenTUI draws a picture only instead of text, never under it. So Udon sends this one itself.

const START = '\u001B_G';
const END = '\u001B\\';
const PICTURE = 77;
/** The longest piece of data that the protocol allows. */
const MAX_PIECE = 4096;
/** One tile, in cells. The terminal repeats it over the screen. */
const TILE = { columns: 32, rows: 16 } as const;
const CELL = { height: 16, width: 8 } as const;
const PIXEL_BYTES = 4;
const WHITE = 255;
const STRENGTH = 0.07;
const HALF = 0.5;

const compress = promisify(deflate);

/** Fine noise under the text. The terminal keeps the picture, so a frame costs nothing. */
export class Grain {
  readonly #renderer: CliRenderer;
  readonly #write: (text: string) => void;
  #strength = 0;
  #next = '';
  #isSent = false;

  public constructor(renderer: CliRenderer, write: (text: string) => void) {
    this.#renderer = renderer;
    this.#write = write;
    // Between two frames, so that it never lands inside another command to the terminal.
    renderer.on('frame', () => {
      if (this.#next !== '') {
        this.#write(this.#next);
        this.#next = '';
      }
    });
    renderer.on('resize', () => {
      void this.#draw();
    });
  }

  public get isSupported(): boolean {
    const { capabilities } = this.#renderer;
    return capabilities !== null && capabilities.kitty_graphics && capabilities.rgb;
  }

  public async show(strength: number): Promise<void> {
    const isShown = this.#isSent || strength === 0;
    if (strength !== this.#strength || !isShown) {
      this.#strength = strength;
      await this.#draw();
    }
  }

  /** The picture stays in some terminals after the program ends. */
  public remove(): void {
    if (this.isSupported) {
      this.#write(command(`a=d,d=I,i=${PICTURE}`));
    }
  }

  async #draw(): Promise<void> {
    if (!this.isSupported) {
      return;
    }
    const strength = this.#strength;
    const picture = strength === 0 ? '' : await this.#createPicture(strength);
    if (strength === this.#strength) {
      this.#isSent = true;
      this.#next = command(`a=d,d=I,i=${PICTURE}`) + picture;
      this.#renderer.requestRender();
    }
  }

  async #createPicture(strength: number): Promise<string> {
    const { height, resolution, width } = this.#renderer;
    const cellWidth = resolution === null ? CELL.width : Math.round(resolution.width / width);
    const cellHeight = resolution === null ? CELL.height : Math.round(resolution.height / height);
    const size = { height: TILE.rows * cellHeight, width: TILE.columns * cellWidth };
    const pixels = createNoise(size.width * size.height, strength * STRENGTH);
    const data = await compress(pixels);
    let text = send(data.toString('base64'), size);
    for (let row = 0; row < height; row += TILE.rows) {
      for (let column = 0; column < width; column += TILE.columns) {
        const columns = Math.min(TILE.columns, width - column);
        const rows = Math.min(TILE.rows, height - row);
        const place = `p=${row * width + column + 1},w=${columns * cellWidth},h=${rows * cellHeight}`;
        text += `\u001B[${row + 1};${column + 1}H`;
        text += command(`a=p,i=${PICTURE},z=-1,C=1,c=${columns},r=${rows},${place}`);
      }
    }
    // The cursor goes back, because the next frame can hold no cursor move.
    return `\u001B7${text}\u001B8`;
  }
}

function createNoise(count: number, strength: number): Uint8Array {
  const pixels = new Uint8Array(count * PIXEL_BYTES);
  for (let index = 0; index < pixels.length; index += PIXEL_BYTES) {
    const value = Math.random() - HALF;
    pixels.fill(value < 0 ? 0 : WHITE, index, index + PIXEL_BYTES - 1);
    pixels[index + PIXEL_BYTES - 1] = Math.round((Math.abs(value) / HALF) * strength * WHITE);
  }
  return pixels;
}

function send(data: string, { height, width }: { height: number; width: number }): string {
  const pieces = data.match(new RegExp(`.{1,${MAX_PIECE}}`, 'gu')) ?? [];
  return pieces
    .map((piece, index) => {
      const head = index === 0 ? `a=t,i=${PICTURE},f=32,o=z,s=${width},v=${height},` : '';
      return command(`${head}m=${index === pieces.length - 1 ? 0 : 1}`, piece);
    })
    .join('');
}

function command(keys: string, data = ''): string {
  return `${START}${keys},q=2;${data}${END}`;
}
