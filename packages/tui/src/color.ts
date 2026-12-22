import { RGBA } from '@opentui/core';

export type Rgb = readonly [red: number, green: number, blue: number];

export const BLACK: Rgb = [0, 0, 0];

const FULL = 255;

export function parseColor(hex: string): Rgb {
  const color = Bun.color(hex, '[rgb]');
  if (color === null) {
    throw new Error(`"${hex}" is not a color.`);
  }
  return color;
}

export function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  const [red, green, blue] = from;
  const [toRed, toGreen, toBlue] = to;
  return [
    red + (toRed - red) * amount,
    green + (toGreen - green) * amount,
    blue + (toBlue - blue) * amount,
  ];
}

export function toRgba([red, green, blue]: Rgb, opacity = 1): RGBA {
  return RGBA.fromInts(
    Math.round(red),
    Math.round(green),
    Math.round(blue),
    Math.round(opacity * FULL),
  );
}

// The numbers of WCAG 2, "relative luminance" and "contrast ratio".
const WEIGHTS = { blue: 0.0722, green: 0.7152, red: 0.2126 } as const;
const CURVE = {
  divisor: 1.055,
  linear: 12.92,
  offset: 0.055,
  power: 2.4,
  start: 0.04045,
} as const;
const FLARE = 0.05;

export function luminance(color: Rgb): number {
  const [red, green, blue] = color;
  return (
    toLinear(red) * WEIGHTS.red + toLinear(green) * WEIGHTS.green + toLinear(blue) * WEIGHTS.blue
  );
}

function toLinear(value: number): number {
  const part = value / FULL;
  return part <= CURVE.start
    ? part / CURVE.linear
    : ((part + CURVE.offset) / CURVE.divisor) ** CURVE.power;
}

export function contrast(one: Rgb, other: Rgb): number {
  const [first, second] = [luminance(one), luminance(other)];
  return (Math.max(first, second) + FLARE) / (Math.min(first, second) + FLARE);
}
