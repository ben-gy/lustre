/**
 * contrast.test.ts — "screenshot it and look" cannot see an invisible game piece.
 *
 * A shape that is on-screen, correctly sized, non-overlapping and the same colour as its background
 * passes every geometry check there is, and on a deliberately moody dark palette a human reads
 * "invisible" as "atmosphere". So every colour that carries meaning is held to WCAG 2.1 §1.4.11's
 * 3:1 floor for a non-text graphic, against every surface it can actually be drawn on.
 *
 * This pins the CONSTANTS. Only the browser can prove what was actually painted — a piece drawn
 * under something, at the wrong alpha, or not at all — which is why Step 11 also samples real pixels.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HUE_COLOR, MEANINGFUL, OPAL_COLOR, PALETTE, SURFACES, TIER_COLOR, contrast } from '../src/palette';
import { HUE_GLYPH, OPAL_GLYPH } from '../src/cards';

describe('everything meaningful is visible on everything it sits on', () => {
  for (const [name, colour] of Object.entries(MEANINGFUL)) {
    for (const surface of SURFACES) {
      it(`${name} on ${surface}`, () => {
        const ratio = contrast(colour, surface);
        expect(ratio, `${name} ${colour} on ${surface} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it('secondary text clears the 4.5:1 text floor, not just the 3:1 graphic floor', () => {
    for (const surface of SURFACES) {
      expect(contrast(PALETTE.dim, surface), `dim on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(PALETTE.ink, surface), `ink on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('the hues are told apart by more than hue', () => {
  /**
   * THE GLYPH IS THE GUARANTEE, and this is a measured conclusion rather than a preference.
   *
   * The obvious assertion — that no two grit colours sit close together in luminance, so a greyscale
   * screenshot still separates them — is not satisfiable here, and it is worth writing down why
   * instead of quietly lowering it. Five marks that must EACH clear 3:1 against a dark ground are all
   * forced into the light end of the range, which leaves very little room between them: measured,
   * Topaz and Malachite came out 1.03:1 apart and four other pairs sat under 1.3. Shifting any one of
   * them to open a gap closes a different one (dropping Malachite to #28ad7c separates it from Topaz
   * at 1.51 and collapses it onto Garnet at 1.05).
   *
   * So colour is deliberately NOT load-bearing. Every hue is rendered with a distinct glyph in every
   * place it appears, and that is what the tests below pin.
   */
  it('every hue has its own glyph, and no two share one', () => {
    expect(HUE_GLYPH).toHaveLength(HUE_COLOR.length);
    expect(new Set(HUE_GLYPH).size, `glyphs collide: ${HUE_GLYPH.join(' ')}`).toBe(HUE_GLYPH.length);
    expect(HUE_GLYPH.includes(OPAL_GLYPH), 'the wild shares a glyph with a hue').toBe(false);
    for (const g of HUE_GLYPH) expect(g.trim().length).toBeGreaterThan(0);
  });

  it('the renderer never emits a hue colour without its glyph beside it', () => {
    // A hue class with no glyph is a mark that only colour distinguishes — exactly what the note
    // above says must not exist. Every template that tints by hue must also print HUE_GLYPH.
    for (const file of ['src/view.ts', 'src/ui.ts']) {
      const body = readFileSync(resolve(process.cwd(), file), 'utf8');
      for (const line of body.split('\n')) {
        if (!/class="[^"]*\bh\$\{/.test(line) && !/`h\$\{/.test(line)) continue;
        if (/HUE_GLYPH/.test(line)) continue;
        // Allow a multi-line template: look for the glyph within the same statement.
        const idx = body.indexOf(line);
        const window = body.slice(Math.max(0, idx - 200), idx + 400);
        expect(/HUE_GLYPH/.test(window), `${file}: hue tint with no glyph near: ${line.trim().slice(0, 80)}`).toBe(true);
      }
    }
  });

  it('the tier stripes are separated by brightness, which is the point of them', () => {
    expect(contrast(TIER_COLOR[0], TIER_COLOR[1])).toBeGreaterThan(1.5);
    expect(contrast(TIER_COLOR[1], TIER_COLOR[2])).toBeGreaterThan(1.5);
  });
});

describe('the renderer takes its colours from the palette', () => {
  /**
   * The reason the palette can be pinned at all. A hex literal in a renderer or a stylesheet is a
   * colour nothing measures, and that is exactly how an invisible piece ships.
   */
  const files = ['src/view.ts', 'src/ui.ts', 'src/styles/main.css'];
  const known = new Set(
    [...Object.values(PALETTE), ...HUE_COLOR, OPAL_COLOR, ...TIER_COLOR].map((c) => c.toLowerCase()),
  );

  for (const file of files) {
    it(`${file} introduces no unmeasured colour`, () => {
      const body = readFileSync(resolve(process.cwd(), file), 'utf8');
      const literals = [...body.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
      const strays = literals.filter((c) => !known.has(c) && !/^#(fff|000)$/.test(c));
      expect(strays, `unmeasured colours in ${file}: ${[...new Set(strays)].join(', ')}`).toEqual([]);
    });
  }
});
