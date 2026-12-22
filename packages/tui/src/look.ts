import { z } from "zod";

export const EFFECTS = ["grain", "vignette", "bloom"] as const;
export type EffectName = (typeof EFFECTS)[number];

export const MAX_AMOUNT = 100;
const USUAL_AMOUNT = 70;
/** The amount at which an effect has the strength that its file names. */
const NORMAL_AMOUNT = 50;

const usualEffect = { amount: USUAL_AMOUNT, isOn: true } as const;
const effect = z.object({ amount: z.number().min(0).max(MAX_AMOUNT), isOn: z.boolean() });

const look = z.object({
  effects: z
    .object({ bloom: effect, grain: effect, vignette: effect })
    .default({ bloom: usualEffect, grain: usualEffect, vignette: usualEffect }),
  theme: z.string().default("Udon"),
});

export type Effect = Readonly<z.infer<typeof effect>>;
/** What the developer chose in `/theme`. */
export type Look = Readonly<z.infer<typeof look>>;

/** Reads a saved look. A look that Udon cannot read becomes the usual one. */
export function parseLook(saved: unknown): Look {
  const { data } = look.safeParse(saved);
  return data ?? look.parse({});
}

export function strengthOf({ amount, isOn }: Effect): number {
  return isOn ? amount / NORMAL_AMOUNT : 0;
}

/** Switches an effect. One that has no amount gets the usual one. */
export function toggle({ amount, isOn }: Effect): Effect {
  return { amount: amount === 0 ? USUAL_AMOUNT : amount, isOn: !isOn };
}
