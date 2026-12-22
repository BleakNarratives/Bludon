import { FrameBufferRenderable } from '@opentui/core';
import type { RenderContext } from '@opentui/core';

import { mix, toRgba } from './color.ts';
import type { Light, Mood, Theme } from './theme.ts';

/** The light changes its color in this many ticks. */
const TURN_TICKS = 12;
/** Where the light comes from, as a part of the screen: low, and right of the middle. */
const SOURCE = { left: 0.8, reach: 0.78, top: 1.02 } as const;
/** The source moves a little while Udon works. A pause keeps a slow connection free. */
const DRIFT = { distance: 0.03, pause: 8, ticks: 14 } as const;
const MIDDLE = 0.5;

/** The soft light behind the whole screen. Its color is the state of the session. */
export class Backdrop extends FrameBufferRenderable {
  #isPlain: boolean;
  #theme: Theme;
  #mood: Mood = 'calm';
  #before: Mood = 'calm';
  #turn = TURN_TICKS;
  #drift = 0;

  public constructor(context: RenderContext, theme: Theme, isPlain: boolean) {
    const { height, width } = context;
    super(context, { height, left: 0, position: 'absolute', top: 0, width });
    this.#theme = theme;
    this.#isPlain = isPlain;
    this.#paint();
  }

  public tick(mood: Mood): void {
    if (mood !== this.#mood) {
      this.#before = this.#mood;
      this.#mood = mood;
      this.#turn = 0;
    }
    const isTurning = this.#turn < TURN_TICKS;
    if (isTurning) {
      this.#turn += 1;
    }
    if (mood === 'works') {
      this.#drift += 1;
    }
    const isDrifting = mood === 'works' && !this.#isPlain && this.#drift % DRIFT.pause === 0;
    if (isTurning || isDrifting) {
      this.#paint();
    }
  }

  /** Without 24-bit color, one bar shows the state instead of the light. */
  public setPlain(isPlain: boolean): void {
    if (isPlain !== this.#isPlain) {
      this.#isPlain = isPlain;
      this.#paint();
    }
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#paint();
  }

  public fit(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.frameBuffer.resize(width, height);
    this.#paint();
  }

  #paint(): void {
    const { height, width } = this.frameBuffer;
    const [far, middle, near] = this.#blend();
    if (this.#isPlain) {
      this.frameBuffer.clear(toRgba(far));
      this.frameBuffer.fillRect(0, 0, 1, height, toRgba(near));
      this.requestRender();
      return;
    }
    const left = width * (SOURCE.left + DRIFT.distance * Math.sin(this.#drift / DRIFT.ticks));
    const top = height * SOURCE.top;
    for (let row = 0; row < height; row += 1) {
      for (let column = 0; column < width; column += 1) {
        const across = (column - left) / (width * SOURCE.reach);
        const distance = Math.min(1, Math.hypot(across, (row - top) / height));
        const color =
          distance < MIDDLE
            ? mix(near, middle, distance / MIDDLE)
            : mix(middle, far, (distance - MIDDLE) / MIDDLE);
        this.frameBuffer.fillRect(column, row, 1, 1, toRgba(color));
      }
    }
    this.requestRender();
  }

  #blend(): Light {
    const { lights } = this.#theme;
    const [far, middle, near] = lights[this.#before];
    const [toFar, toMiddle, toNear] = lights[this.#mood];
    const amount = this.#turn / TURN_TICKS;
    return [mix(far, toFar, amount), mix(middle, toMiddle, amount), mix(near, toNear, amount)];
  }
}
