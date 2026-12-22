import { Renderable } from "@opentui/core";
import type { KeyEvent, MouseEvent, OptimizedBuffer, RenderContext } from "@opentui/core";

import { EFFECTS, MAX_AMOUNT, toggle } from "./look.ts";
import type { Effect, EffectName, Look } from "./look.ts";
import { PANEL_PADDING } from "./panel.ts";
import { drawSpan } from "./text.ts";
import { inkOf, STRENGTH, tintOf } from "./theme.ts";
import type { Theme } from "./theme.ts";

type Effects = Look["effects"];

/** One row for each effect, and one free row between two. */
const ROW_HEIGHT = 2;
const NAME_LEFT = 4;
const BAR = { left: 15, width: 16 } as const;
const CHOSEN = 0.18;
const FILL = { empty: 0.12, end: 0.5, start: 0.35 } as const;
const KEY_STEP = 10;
const MOUSE_STEP = 5;

export interface SlidersOptions {
  readonly effects: Effects;
  /** The effects that this terminal can show. */
  readonly supported: ReadonlySet<EffectName>;
  readonly onChange: (effects: Effects) => void;
}

/** A switch and an amount for each effect. */
export class Sliders extends Renderable {
  readonly #supported: ReadonlySet<EffectName>;
  readonly #onChange: (effects: Effects) => void;
  #effects: Effects;
  #theme: Theme;
  #index = 0;
  #isActive = false;
  #dragged: EffectName | undefined;

  public constructor(
    context: RenderContext,
    theme: Theme,
    { effects, onChange, supported }: SlidersOptions,
  ) {
    super(context, { flexShrink: 0, height: EFFECTS.length * ROW_HEIGHT, width: "100%" });
    this.#theme = theme;
    this.#effects = effects;
    this.#supported = supported;
    this.#onChange = onChange;
  }

  public get isActive(): boolean {
    return this.#isActive;
  }

  public set isActive(isActive: boolean) {
    this.#isActive = isActive;
    this.requestRender();
  }

  public repaint(theme: Theme): void {
    this.#theme = theme;
    this.requestRender();
  }

  public press({ name }: KeyEvent): boolean {
    const effect = EFFECTS[this.#index] ?? "grain";
    switch (name) {
      case "up":
      case "down": {
        const { length } = EFFECTS;
        this.#index = (this.#index + (name === "up" ? length - 1 : 1)) % length;
        this.requestRender();
        return true;
      }
      case "left":
      case "right": {
        const { amount, isOn } = this.#effects[effect];
        this.#setAmount(effect, (isOn ? amount : 0) + (name === "left" ? -KEY_STEP : KEY_STEP));
        return true;
      }
      case "space": {
        this.#set(effect, toggle(this.#effects[effect]));
        return true;
      }
      default: {
        return false;
      }
    }
  }

  protected override onMouseEvent({ type, x: column, y: row }: MouseEvent): void {
    const left = column - this.screenX - BAR.left;
    const amount = Math.round((left / (BAR.width - 1)) * (MAX_AMOUNT / MOUSE_STEP)) * MOUSE_STEP;
    if (type === "drag" && this.#dragged !== undefined) {
      this.#setAmount(this.#dragged, amount);
    }
    if (type === "up" || type === "drag-end") {
      this.#dragged = undefined;
    }
    const index = (row - this.screenY) / ROW_HEIGHT;
    const effect = EFFECTS[index];
    if (type !== "down" || effect === undefined) {
      return;
    }
    this.#index = index;
    if (left >= -1 && left <= BAR.width) {
      this.#dragged = effect;
      this.#setAmount(effect, amount);
    } else {
      this.#set(effect, toggle(this.#effects[effect]));
    }
  }

  protected override renderSelf(buffer: OptimizedBuffer): void {
    for (const [index, name] of EFFECTS.entries()) {
      const isChosen = this.#isActive && index === this.#index;
      this.#draw(buffer, name, { isChosen, top: this.screenY + index * ROW_HEIGHT });
    }
  }

  #setAmount(name: EffectName, amount: number): void {
    const next = Math.max(0, Math.min(MAX_AMOUNT, amount));
    this.#set(name, { amount: next, isOn: next > 0 });
  }

  #set(name: EffectName, effect: Effect): void {
    if (this.#supported.has(name)) {
      this.#effects = { ...this.#effects, [name]: effect };
      this.#onChange(this.#effects);
      this.requestRender();
    }
  }

  #draw(
    buffer: OptimizedBuffer,
    name: EffectName,
    { isChosen, top }: { readonly isChosen: boolean; readonly top: number },
  ): void {
    const { amount, isOn } = this.#effects[name];
    const isSupported = this.#supported.has(name);
    const quiet = inkOf(this.#theme, STRENGTH.quiet);
    const ink = isChosen ? inkOf(this.#theme) : quiet;
    if (isChosen) {
      buffer.fillRect(this.screenX, top, this.width, 1, tintOf(this.#theme, CHOSEN));
    }
    const write = (column: number, text: string, isBold = false): void => {
      drawSpan(buffer, { column: this.screenX + column, row: top }, { color: ink, isBold, text });
    };
    write(PANEL_PADDING, isOn && isSupported ? "●" : "○");
    write(NAME_LEFT, name, isChosen);
    if (!isSupported) {
      write(BAR.left, "not in this terminal");
      return;
    }
    this.#drawBar(buffer, top, isOn ? amount : 0);
    const value = isOn ? `${amount}%` : "off";
    write(this.width - PANEL_PADDING - value.length, value);
  }

  #drawBar(buffer: OptimizedBuffer, top: number, amount: number): void {
    const filled = Math.round((amount / MAX_AMOUNT) * BAR.width);
    for (let cell = 0; cell < BAR.width; cell += 1) {
      const strength = cell < filled ? FILL.start + FILL.end * (cell / BAR.width) : FILL.empty;
      const color = tintOf(this.#theme, strength, "works");
      buffer.fillRect(this.screenX + BAR.left + cell, top, 1, 1, color);
    }
  }
}
