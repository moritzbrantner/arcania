// The colour slots of the board's models, in the kit's order.
import { Color } from "three";

export const slots = [
  "cloth",
  "cloth2",
  "team",
  "trim",
  "plate",
  "steel",
  "leather",
  "dark",
  "skin",
  "hair",
  "wood",
  "glow",
  "stone",
  "moss",
  "ink",
  "eye",
] as const;
export type Slot = (typeof slots)[number];
export type Palette = Partial<Record<Slot, number>>;

const common: Record<Slot, number> = {
  cloth: 0x5d6c86,
  cloth2: 0x50443c,
  team: 0x0f929b,
  trim: 0xd9a441,
  plate: 0x8f9fb0,
  steel: 0xc3d2dc,
  leather: 0x7a4e2e,
  dark: 0x342c33,
  skin: 0xdca27c,
  hair: 0x5c3a24,
  wood: 0x855a34,
  glow: 0x7ff3ff,
  stone: 0x788488,
  moss: 0x5f8442,
  ink: 0x14101c,
  eye: 0xd8d2c0,
};

/** Red, green and blue in linear light, and how much of it shines. */
export function shades(palette: Palette) {
  const colour = new Color();
  return slots.map((slot) => {
    colour.set(palette[slot] ?? common[slot]);
    return [colour.r, colour.g, colour.b, slot === "glow" ? 1 : 0];
  });
}

export type Side = {
  /** What a seat's figures wear. */
  cloth: number;
  /** What its rings shine in. */
  light: number;
  /** A second seat of a team has a broken ring. */
  mate: boolean;
};
/** Even seats fight odd ones: cold colours against hot ones. */
export const sides: Side[] = [
  { cloth: 0x0c9aa3, light: 0x42fff1, mate: false },
  { cloth: 0xc7361f, light: 0xff6a3c, mate: false },
  { cloth: 0x2f6fd0, light: 0x7fb6ff, mate: true },
  { cloth: 0xc02c6b, light: 0xff6aa8, mate: true },
];
