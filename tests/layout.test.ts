/**
 * layout.test.ts — source-level ratchets for the layout bugs found in a real browser.
 *
 * jsdom has no layout engine, so none of these can be caught by rendering here — every one was found
 * by looking at the game at a real width and measuring it. What this file does is stop a fix being
 * quietly reverted. A guard is a ratchet, not a substitute for looking at every mode.
 *
 * Each assertion names the failure it prevents, because a bare `expect(css).toMatch(...)` is
 * impossible to evaluate later and gets deleted by whoever finds it inconvenient.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const css = readFileSync(resolve(process.cwd(), 'src/styles/main.css'), 'utf8');

/** The declarations inside a rule, by selector. */
function block(selector: string): string {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm');
  const m = css.match(re);
  expect(m, `no rule for ${selector}`).not.toBeNull();
  return m![2];
}

describe('the overlay guard', () => {
  it('[hidden] is forced, because Safari lets a class beat the UA rule', () => {
    // Without this a panel with `display:flex` in its class stays visible under the `hidden`
    // attribute — a transparent blur layer over the board that eats every tap.
    expect(css).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none\s*!important/);
  });
});

describe('the action bar can never be pushed off the screen', () => {
  it('the game is exactly the viewport, not merely at least it', () => {
    // Commission at 1280x800 came to eight pixels more than the viewport and put the commit button
    // below the fold — in one mode only, at one width only.
    const g = block('.game');
    expect(g, '.game must be a fixed height or content can push the bar off').toMatch(/height:\s*100dvh/);
    expect(g).toMatch(/height:\s*100vh/);
  });

  it('the board region is the one that scrolls, so the bar stays last', () => {
    expect(block('.gtop')).toMatch(/overflow-y:\s*auto/);
    expect(block('.gtop')).toMatch(/min-height:\s*0/);
  });

  it('the bar is sticky as well, so it survives a layout nobody predicted', () => {
    const bar = block('.actbar');
    expect(bar).toMatch(/position:\s*sticky/);
    expect(bar).toMatch(/bottom:\s*0/);
  });
});

describe('the Lode is the only flexible band', () => {
  it('it flexes and every other band is fixed, which is what makes the budget hold', () => {
    expect(block('.lode')).toMatch(/flex:\s*1\s+1\s+auto/);
    for (const fixed of ['.wheel', '.rivals', '.patrons', '.pool', '.bench']) {
      expect(block(fixed), `${fixed} must not flex, or the budget is not a budget`).toMatch(/flex:\s*0\s+0\s+auto/);
    }
  });

  it('grid cells can actually shrink', () => {
    // A grid column without min-width:0 refuses to go below its content and overflows the phone.
    expect(block('.lrow')).toMatch(/minmax\(0,\s*1fr\)/);
    expect(block('.card')).toMatch(/min-width:\s*0/);
  });

  it('no percentage is used for a dimension that is also a height', () => {
    // A percentage in a custom property used for BOTH width and height resolves against an
    // auto-sized row and renders a 10px strip.
    expect(css).not.toMatch(/--board:\s*\d+%/);
  });
});

describe('the Patron rail wraps rather than scrolling sideways', () => {
  it('it is a wrapping grid with horizontal overflow off', () => {
    // A horizontal scroller put the fifth of five orders off the right edge with nothing to suggest
    // it existed — and in Commission the orders ARE the scoreboard.
    const p = block('.patrons');
    expect(p).toMatch(/grid-template-columns:\s*repeat\(auto-fill/);
    expect(p).toMatch(/overflow-x:\s*hidden/);
    expect(p).not.toMatch(/overflow-x:\s*auto/);
  });

  it('its rows are a whole number of chips tall', () => {
    // A chip sliced through the middle reads as a rendering fault rather than as "there is more".
    const p = block('.patrons');
    const row = Number(p.match(/grid-auto-rows:\s*(\d+)px/)?.[1]);
    const max = Number(p.match(/max-height:\s*(\d+)px/)?.[1]);
    const gap = Number(p.match(/gap:\s*(\d+)px/)?.[1]);
    expect(row).toBeGreaterThan(0);
    expect((max + gap) % (row + gap), `${max}px is not a whole number of ${row}px rows`).toBe(0);
  });

  it('the requirements inside a chip wrap instead of overflowing it', () => {
    expect(block('.pneed')).toMatch(/flex-wrap:\s*wrap/);
  });
});

describe('touch targets', () => {
  it('every control the game is played with is at least 44px', () => {
    for (const [sel, prop] of [
      ['.commit', 'min-height'],
      ['.sheetx', 'height'],
      ['.gtool', 'width'],
      ['.seg', 'min-height'],
      ['.link', 'min-height'],
      ['.primary,\n.secondary', 'min-height'],
    ] as const) {
      const px = Number(block(sel).match(new RegExp(`${prop}:\\s*(\\d+)px`))?.[1]);
      expect(px, `${sel} ${prop} is ${px}px`).toBeGreaterThanOrEqual(44);
    }
    // The chip is round; 52px across clears the target with room for the ring.
    expect(Number(block('.chip').match(/width:\s*(\d+)px/)?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(block('.spar').match(/min-width:\s*(\d+)px/)?.[1])).toBeGreaterThanOrEqual(44);
  });
});

describe('the media queries', () => {
  it('the short-landscape block comes LAST, so the cascade lets it win', () => {
    // An 812x375 landscape phone is 812 WIDE, so it matches the 720px tablet query and would
    // otherwise inherit cards with no room for them. Order, not specificity, is what fixes it.
    const tablet = css.indexOf('@media (min-width: 720px)');
    const desktop = css.indexOf('@media (min-width: 1000px)');
    const landscape = css.indexOf('@media (orientation: landscape)');
    expect(tablet).toBeGreaterThan(-1);
    expect(desktop).toBeGreaterThan(tablet);
    expect(landscape, 'the landscape phone rules must come after the wide ones').toBeGreaterThan(desktop);
  });

  it('every breakpoint the stylesheet defines is one the verification pass walked', () => {
    // If this list grows, the browser matrix has to grow with it — that is the whole point of
    // enumerating them rather than testing one comfortable width.
    const widths = [...css.matchAll(/@media \(min-width: (\d+)px\)/g)].map((m) => Number(m[1]));
    expect(widths.sort((a, b) => a - b)).toEqual([720, 1000]);
  });

  it('reduced motion is honoured', () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});

describe('the footer', () => {
  it('is hidden mid-round and shown everywhere else', () => {
    const main = readFileSync(resolve(process.cwd(), 'src/main.ts'), 'utf8');
    expect(main).toMatch(/classList\.toggle\('playing'/);
    // The engine's mobile.css owns the hiding rule; the game owns the class.
    expect(main.match(/setPlaying\(true\)/g)?.length ?? 0, 'nothing ever enters play mode').toBeGreaterThan(0);
    expect(main.match(/setPlaying\(false\)/g)?.length ?? 0, 'nothing ever leaves it').toBeGreaterThan(2);
  });
});
