import { Renderable } from '@opentui/core';
import type { OptimizedBuffer, RenderContext } from '@opentui/core';

import { BOWL_WIDTH, createColors, HALF, paintBody, paintFace, paintInside } from './bowl.ts';
import type { Colors, Look, Pose, Pot } from './bowl.ts';
import { Fire, paintSteam, paintWood, WOOD_END } from './fire.ts';
import { marginOf } from './layout.ts';
import { blend, ease, fall, part } from './motion.ts';
import { DOWN, Pixels } from './pixels.ts';
import { drawSpan } from './text.ts';
import { inkOf } from './theme.ts';
import type { Theme } from './theme.ts';
import {
  fillOf,
  paintCake,
  paintEgg,
  paintNoodles,
  paintOnions,
  paintPour,
  paintSheet,
  paintSpice,
} from './toppings.ts';

export type Ingredient = 'broth' | 'cake' | 'egg' | 'noodles' | 'spice' | 'toppings';

const SECOND = 1000;
const LONG_AGO = -1000;
/** The part of the screen that the words need. */
export const WIDE = { min: 100, part: 0.5 } as const;
/** On a narrow screen, the words stand under the bowl. A low one has no space for both. */
const WORD_ROWS = 18;
/** The space of the bowl with all that is over and under it, in units. */
const SPACE = { height: 24, over: 4.6, width: 20 } as const;
const MAX_SCALE = 4;
const DROP_IN = 0.9;
/** The first row of the bowl in the logo. */
const LOGO_ROW = 3;

/** When each thing happens after the last step, in seconds. */
const CUE = {
  blink: { at: 3.5, length: 0.18 },
  fire: { ends: 3.7, fades: 0.5, grows: 0.9, starts: 0.2 },
  fly: { length: 0.75, starts: 4.7 },
  hop: { height: 0.9, speed: 9 },
  laugh: 3.9,
  move: 0.8,
  rest: 0.5,
  wake: 3.4,
} as const;
const END = CUE.fly.starts + CUE.fly.length;
const SHAKE = { size: 0.09, speed: 45 } as const;
const STEAM = { cooks: 1, idle: 0.35 } as const;
const CAPTIONS = [
  { text: 'The fire is on', until: 1.4 },
  { text: 'It smells good already', until: 2.6 },
  { text: 'Somebody wakes up in there', until: CUE.wake },
  { text: 'Udon is ready', until: CUE.fly.starts },
] as const;

/** The large bowl of the first start. Each step puts something into it, and the last one cooks it. */
export class Kitchen extends Renderable {
  readonly #fire = new Fire();
  readonly #since = new Map<Ingredient, number>();
  readonly #opened = performance.now();
  readonly #cooked = Promise.withResolvers<boolean>();
  #theme: Theme;
  #colors: Colors;
  #cooksSince: number | undefined;

  public constructor(context: RenderContext, theme: Theme) {
    super(context, { height: '100%', left: 0, position: 'absolute', top: 0, width: '100%' });
    this.#theme = theme;
    this.#colors = createColors(theme);
  }

  public get isCooking(): boolean {
    return this.#cooksSince !== undefined;
  }

  /** The seconds since the last step. */
  get #cooking(): number {
    return this.#cooksSince === undefined ? 0 : secondsSince(this.#cooksSince);
  }

  /** Without `isNew`, it was in the bowl before. */
  public put(ingredient: Ingredient, isNew = true): void {
    if (!this.#since.has(ingredient)) {
      this.#since.set(ingredient, isNew ? performance.now() : LONG_AGO * SECOND);
    }
  }

  public takeOut(ingredient: Ingredient): void {
    this.#since.delete(ingredient);
  }

  /** Lights the fire. Ends when the bowl stands where the logo of the session is. */
  public async cook(): Promise<void> {
    this.#cooksSince = performance.now();
    await this.#cooked.promise;
  }

  public skip(): void {
    this.#cooked.resolve(true);
  }

  public tick(): void {
    if (this.isCooking) {
      const { ends, fades, grows, starts } = CUE.fire;
      const seconds = this.#cooking;
      const strength = part(seconds, starts, grows) * (1 - part(seconds, ends, fades));
      this.#fire.tick(this.#rest().scale, strength);
      if (seconds > END) {
        this.#cooked.resolve(true);
      }
    }
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.#colors = createColors(theme);
    this.requestRender();
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    const { height, width } = this;
    const hasRoom = width >= WIDE.min || (height - WORD_ROWS) * DOWN >= SPACE.height;
    if (!hasRoom && !this.isCooking) {
      return;
    }
    const pixels = new Pixels(width, height);
    const pose = this.#pose();
    const pot = { colors: this.#colors, pixels, pose };
    this.#paintGround(pot);
    this.#paintBowl(pot);
    pixels.draw(buffer);
    this.#drawCaption(buffer);
  }

  /** The fire and the wood stay on the ground when the bowl hops or flies. */
  #paintGround({ colors, pixels }: Pot): void {
    const seconds = this.#cooking;
    const { left, top, ...pose } = this.#rest();
    const ground = {
      ...pose,
      left: blend(left, this.#centre(), ease(part(seconds, 0, CUE.move))),
      top,
    };
    const strength =
      part(secondsSince(this.#opened), DROP_IN, DROP_IN) *
      (1 - part(seconds, CUE.fly.starts, CUE.fly.length * HALF));
    paintWood({ colors, pixels, pose: ground }, strength);
    if (this.isCooking) {
      this.#fire.paint({ colors, pixels, pose: ground });
    }
  }

  #paintBowl(pot: Pot): void {
    const now = secondsSince(this.#opened);
    const seconds = this.#cooking;
    const rest = this.isCooking ? seconds - CUE.rest : undefined;
    const broth = this.#age('broth');
    paintInside(pot, fillOf(broth));
    paintSheet(pot, rest);
    paintNoodles(pot, this.#age('noodles'), now);
    // Without their steps, these fall while the bowl cooks.
    paintOnions(pot, this.#age('toppings') ?? rest);
    paintEgg(pot, this.#age('egg'));
    paintSpice(pot, this.#age('spice'));
    paintCake(pot, this.#age('cake') ?? rest);
    paintPour(pot, broth);
    paintBody(pot);
    paintFace(pot, chooseLook(seconds));
    const heat = this.isCooking ? STEAM.cooks : STEAM.idle;
    paintSteam(pot, now, fillOf(broth) * heat * pot.pose.tilt);
  }

  #age(ingredient: Ingredient): number | undefined {
    const since = this.#since.get(ingredient);
    return since === undefined ? undefined : secondsSince(since);
  }

  #pose(): Pose {
    const rest = this.#rest();
    const dropped = part(secondsSince(this.#opened), 0, DROP_IN);
    const start = rest.top - (rest.top + BOWL_WIDTH * rest.scale) * fall(dropped);
    if (!this.isCooking) {
      return { ...rest, top: start };
    }
    const seconds = this.#cooking;
    const boils = part(seconds, 1, 1) * (1 - part(seconds, CUE.wake, 1));
    const shake = Math.sin(seconds * SHAKE.speed) * SHAKE.size * boils * rest.scale;
    const left = blend(rest.left, this.#centre(), ease(part(seconds, 0, CUE.move))) + shake;
    const laughs = seconds > CUE.laugh && seconds < CUE.fly.starts;
    const hop = laughs ? Math.abs(Math.sin((seconds - CUE.laugh) * CUE.hop.speed)) : 0;
    const flies = ease(part(seconds, CUE.fly.starts, CUE.fly.length));
    return {
      left: blend(left, marginOf(this.width), flies),
      scale: blend(rest.scale, 1, flies),
      tilt: 1 - flies,
      top: blend(start - hop * CUE.hop.height * rest.scale, LOGO_ROW * DOWN, flies),
    };
  }

  #centre(): number {
    return (this.width - BOWL_WIDTH * this.#rest().scale) * HALF;
  }

  /** Where the bowl stands during the steps. */
  #rest(): Pose {
    const isWide = this.width >= WIDE.min;
    const width = isWide ? this.width * WIDE.part : this.width;
    const height = (isWide || this.isCooking ? this.height : this.height - WORD_ROWS) * DOWN;
    const fits = Math.min(width / SPACE.width, height / SPACE.height);
    const scale = Math.max(1, Math.min(MAX_SCALE, Math.floor(fits)));
    return {
      left: Math.round((width - BOWL_WIDTH * scale) * HALF),
      scale,
      tilt: 1,
      top: Math.round(Math.max(0, height - SPACE.height * scale) * HALF + SPACE.over * scale),
    };
  }

  #drawCaption(buffer: OptimizedBuffer): void {
    const { scale, top } = this.#rest();
    const seconds = this.#cooking;
    const caption = CAPTIONS.find(({ until }) => seconds < until);
    if (!this.isCooking || caption === undefined) {
      return;
    }
    const row = Math.min(this.height - 1, Math.ceil((top + WOOD_END * scale) / DOWN) + 1);
    const column = Math.floor((this.width - caption.text.length) * HALF);
    drawSpan(
      buffer,
      { column, row },
      { color: inkOf(this.#theme), isBold: true, text: caption.text },
    );
  }
}

function secondsSince(time: number): number {
  return (performance.now() - time) / SECOND;
}

/** It sleeps until the soup is warm. */
function chooseLook(seconds: number): Look {
  if (seconds < CUE.wake) {
    return 'sleeps';
  }
  if (part(seconds, CUE.blink.at, CUE.blink.length) % 1 > 0) {
    return 'blinks';
  }
  return seconds > CUE.laugh && seconds < CUE.fly.starts ? 'laughs' : 'awake';
}
