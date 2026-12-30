import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const css = readFileSync(new URL("../../src/web/ui/tokens.css", import.meta.url), "utf8");
const declared = new Map(
  [...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name ?? "", value ?? ""]),
);

type Theme = "light" | "dark";
type Rgb = readonly [number, number, number];

function color(name: string, theme: Theme): Rgb {
  const value = declared.get(name) ?? "";
  const alias = /^var\(--([\w-]+)\)$/.exec(value)?.[1];
  if (alias) return color(alias, theme);
  const hexes = value.match(/#[0-9a-f]{6}/g) ?? [];
  const hex = theme === "dark" ? hexes.at(-1) : hexes[0];
  if (!hex) throw new Error(`no colour for --${name}`);
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16);
  return [channel(1), channel(3), channel(5)];
}

const mix = (over: Rgb, under: Rgb, share: number): Rgb => {
  const channel = (index: 0 | 1 | 2) => over[index] * share + under[index] * (1 - share);
  return [channel(0), channel(1), channel(2)];
};

function luminance(rgb: Rgb): number {
  const [r = 0, g = 0, b = 0] = rgb.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const AA_TEXT = 4.5;
const CHIP_SHARE = 0.06;
const tint = Number.parseFloat(declared.get("tint") ?? "") / 100;
const surfaces = ["surface", "surface-2"];
const tones = ["attention", "ok", "warn", "bad"].map((name) => [name, `${name}-fill`] as const);
const domains = ["fleet", "clock", "tasks", "prs", "usage", "standards", "models"].map(
  (name) => `domain-${name}`,
);
const accents = [
  ...tones,
  ...["neutral", "brand", ...domains].map((name) => [name, name] as const),
];

describe.each(["light", "dark"] as const)("the %s theme meets AA", (theme) => {
  const of = (name: string) => color(name, theme);
  const failing = (pairs: (readonly [label: string, text: Rgb, on: Rgb])[]) =>
    pairs.flatMap(([label, text, on]) => {
      const ratio = contrast(text, on);
      return ratio >= AA_TEXT ? [] : [`${label}: ${ratio.toFixed(2)}`];
    });

  test("for text on the page and cards", () => {
    const names = ["text", "text-muted", "text-faint", ...accents.map(([name]) => name)];
    const pairs = ["bg", ...surfaces].flatMap((on) =>
      names.map((name) => [`${name} on ${on}`, of(name), of(on)] as const),
    );
    expect(failing(pairs)).toEqual([]);
  });

  test("for pills, chips and tinted tiles", () => {
    const pairs = surfaces.flatMap((on) => {
      const chip = mix(of("text"), of(on), CHIP_SHARE);
      const tinted = accents.flatMap(([name, fill]) => {
        const ground = mix(of(fill), of(on), tint);
        return [
          [`${name} on its tint over ${on}`, of(name), ground] as const,
          [`muted text on the ${name} tint over ${on}`, of("text-muted"), ground] as const,
        ];
      });
      return [[`chip over ${on}`, of("text-muted"), chip] as const, ...tinted];
    });
    expect(failing(pairs)).toEqual([]);
  });

  test("for chart series, as graphics", () => {
    const ratios = [1, 2, 3, 4, 5, 6, "muted"].map((n) =>
      contrast(of(`series-${n}`), of("surface")),
    );
    expect(Math.min(...ratios)).toBeGreaterThanOrEqual(3);
  });

  test("for the app bar and solid fills", () => {
    expect(
      failing([
        ["bar text", of("bar-text"), of("bar")],
        ["late freshness", of("bar-warn"), of("bar")],
        ["current tab", of("on-bar-active"), of("bar-active")],
        ["badge", of("on-attention"), of("attention-solid")],
        ...["brand", ...domains].map(
          (name) => [`page icon on ${name}`, of("surface"), of(name)] as const,
        ),
      ]),
    ).toEqual([]);
  });
});
