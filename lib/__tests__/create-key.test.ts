// The button that saves a capture: its words read on every look, pale and solid, for every kind it makes.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CaptureButtonKind } from "@/lib/capture-context";
import {
  CREATE_RECIPES,
  PALE,
  SOLID_TILE,
  createColors,
} from "@/lib/create-key";
import { LOOKS, type Look } from "@/lib/themes";

const KINDS = Object.keys(CREATE_RECIPES) as CaptureButtonKind[];

type Triple = [number, number, number];
const gam = (v: number) =>
  v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
const lin = (v: number) =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

function toLab(rgb: Triple): Triple {
  const [x, y, z] = rgb.map(lin);
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function toRgb([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    clamp(gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp(gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp(gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}
function lab(css: string): Triple {
  const hex = css.match(/^#([0-9a-f]{6})$/i);
  if (hex)
    return toLab(
      [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255) as Triple,
    );
  const ok = css.match(/^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/);
  if (!ok) throw new Error(`not a colour this test reads: ${css}`);
  const h = (Number(ok[3]) * Math.PI) / 180;
  return [Number(ok[1]), Number(ok[2]) * Math.cos(h), Number(ok[2]) * Math.sin(h)];
}
const blend = (a: Triple, b: Triple, keep: number) =>
  a.map((v, i) => (keep / 100) * v + (1 - keep / 100) * b[i]) as Triple;
/** `color-mix(in oklab, a keep%, b)`. */
const mixed = (a: string, b: string, keep: number) =>
  toRgb(blend(lab(a), lab(b), keep));
/** A colour at that much strength over what is behind it. */
const over = (color: string, part: number, ground: Triple) =>
  blend(toRgb(lab(color)), ground, part);
function contrast(a: Triple, b: Triple): number {
  const lum = (c: Triple) =>
    0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const CSS = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
/** What a look's tokens come to: every block that applies to it, the later one winning. */
function tokensOf(look: Look): Record<string, string> {
  const selectors = [
    ":root",
    ...(look.mode === "dark" ? ['[data-theme="dark"]'] : []),
    `:root[data-palette="${look.id}"]`,
  ];
  const all: Record<string, string> = {};
  for (const selector of selectors) {
    for (const block of CSS.split(`\n${selector} {`).slice(1)) {
      const body = block.slice(0, block.indexOf("\n}"));
      for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
        all[name] = value.trim();
    }
  }
  return all;
}

describe("the button that saves a capture", () => {
  const cases = LOOKS.flatMap((look) => KINDS.map((kind) => ({ look, kind })));

  it.each(cases)("reads solid on $look.id, making a $kind", ({ look, kind }) => {
    const t = tokensOf(look);
    const { color, fillKeep } = CREATE_RECIPES[kind];
    const fill = mixed(t[color], t["--ink"], fillKeep);
    const words = toRgb(lab(t["--floating"]));
    expect(contrast(words, fill)).toBeGreaterThanOrEqual(4.5);
    // The arrow is a shape, so it asks for less than words do.
    const tile = over(t["--floating"], SOLID_TILE, fill);
    expect(contrast(words, tile)).toBeGreaterThanOrEqual(3);
  });

  it.each(cases)("reads pale on $look.id, making a $kind", ({ look, kind }) => {
    const t = tokensOf(look);
    const { color, ink, inkKeep } = CREATE_RECIPES[kind];
    const words = mixed(t[ink], t["--ink"], inkKeep);
    // The bar's own ground, the phone's page and the strip on its keyboard.
    for (const ground of [look.card, look.ground, t["--floating"]]) {
      const button = over(t[color], PALE.button, toRgb(lab(ground)));
      expect(contrast(words, button)).toBeGreaterThanOrEqual(4.5);
      const tile = over(t[color], PALE.tile, button);
      expect(contrast(words, tile)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(KINDS)("wears the colour of a %s, written or not", (kind) => {
    const color = `var(${CREATE_RECIPES[kind].color})`;
    expect(createColors(kind, false).background).toContain(color);
    expect(createColors(kind, true).background).toContain(color);
  });

  it("has a colour for each kind that no other kind has", () => {
    expect(new Set(KINDS.map((k) => CREATE_RECIPES[k].color)).size).toBe(
      KINDS.length,
    );
  });
});
