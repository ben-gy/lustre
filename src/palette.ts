// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ben Richardson — https://benrichardson.dev
// See ADDITIONAL-TERMS.md for the section 7(b) attribution requirement.
//
// Lustre — every colour that carries meaning, in one place so it can be MEASURED.
//
// Colour literals inlined in a renderer cannot be pinned, and "it looks moody" is exactly what an
// invisible game piece looks like on a dark palette: a sibling game shipped walls at 1.14:1 against
// their board, drawn in the right cells at the right size and completely invisible, and the
// screenshot looked great. tests/contrast.test.ts holds every entry here to 3:1 against every
// surface it can actually be drawn on.
//
// Colour is never the only signal. Each hue also carries a distinct glyph — ▲ ◆ ● ■ ✶ — rendered
// identically on the pool button, the cost pill, the card face, the bench column, the Patron chip,
// the rival chip and the results table, so the game is playable in greyscale.

export const PALETTE = {
  /** The page behind everything. */
  bg: '#12141a',
  /** Cards, the pool buttons, the bench — the surface most pieces sit on. */
  surface: '#232733',
  /** Raised panels: sheets, the action bar, the wheel band. */
  panel: '#2c3140',
  /** Hairlines and inactive tracks — decoration, sitting on a panel rather than on the page. */
  line: '#454c60',
  /**
   * The boundary of a CONTROL: cards, pool chips, bench spars, segmented buttons.
   *
   * Measured in the browser, not chosen. Cards were drawn with the hairline colour, which is 2.15:1
   * against the page — and a card's fill is only 1.5:1 against it, so the border was carrying almost
   * the whole "this is a tappable thing" signal at below the 3:1 floor WCAG sets for exactly that.
   * It looked fine in a screenshot, which is the entire problem with judging this by eye.
   */
  edge: '#7f88a6',
  /** Body text. */
  ink: '#eef1f7',
  /** Secondary text. Held to 4.5:1 because it is text, not a graphic. */
  dim: '#a7b0c4',
  /** The accent: Lustre itself, the dial, and anything the player has banked. */
  lustre: '#f2c14e',
  /** A warning — the price about to rise, a bench that is full. */
  warn: '#f2795e',
  /** Confirmation: affordable, ready, taken. */
  good: '#59d49b',
} as const;

/** The four grit hues, plus the wild. Order matters — it is the cost rotation's order. */
export const HUE_COLOR = ['#ee6a83', '#f2b134', '#4bd6a0', '#66aef7'];
export const OPAL_COLOR = '#cfc9ec';

/** Tier tint for a card's stripe, by brightness rather than by hue so it survives colour blindness. */
export const TIER_COLOR = ['#7f879c', '#b3bccf', '#eef1f7'];

/** Every surface a meaningful mark can be drawn on. The contrast test crosses these with the marks. */
export const SURFACES = [PALETTE.bg, PALETTE.surface, PALETTE.panel] as const;

/** Everything that carries meaning on the play surface, by name, for the contrast test to enumerate. */
export const MEANINGFUL: Record<string, string> = {
  garnet: HUE_COLOR[0],
  topaz: HUE_COLOR[1],
  malachite: HUE_COLOR[2],
  azurite: HUE_COLOR[3],
  opal: OPAL_COLOR,
  lustre: PALETTE.lustre,
  warn: PALETTE.warn,
  good: PALETTE.good,
  ink: PALETTE.ink,
  dim: PALETTE.dim,
  edge: PALETTE.edge,
  tierRough: TIER_COLOR[0],
  tierBright: TIER_COLOR[1],
  tierDeep: TIER_COLOR[2],
};

// ── contrast maths, shared by the test and by nothing else at runtime ───────────────────────────

export function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
