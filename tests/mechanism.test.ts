/**
 * mechanism.test.ts — did the rule actually FIRE?
 *
 * The balance suite measures outcomes, and a broken mechanic just shifts an outcome, so the curve
 * can never tell you the mechanic works. A shared dial that silently degenerated into a personal
 * escalator would still produce a plausible leader curve, tidy seat means and sane game lengths —
 * and the game would have no original mechanism in it at all.
 *
 * So everything here audits the EVENT STREAM from outside the rules, at zero tolerance, against
 * arithmetic written out a second time on purpose. `auditPrice` in the helper deliberately does not
 * import `cutPrice` or `stepPrice`; an audit that reuses the game's own formula agrees with itself
 * through any change to it, which is the definition of a tautology.
 */

import { describe, expect, it } from 'vitest';
import { MODE_IDS, MODES, type ModeId } from '../src/modes';
import {
  actingSeat, applyPly, bandOf, createState, cutPrice, handSize, legalActions, pips, roughCount,
  stepPrice, V_CUT,
} from '../src/rules';
import { HAND_CAP, PIP_CAP, SHELF_CAP } from '../src/cards';
import { choose, tierOf } from '../src/bot';
import { auditMechanism, kthCutPriceVariance, meanOf, runMany, seedFamily } from './helpers/sim';

const N = 120;

describe('every conversion was charged the published price', () => {
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of [2, 3, 4]) {
      it(`${mode} ${n}P: zero mispriced conversions, zero dial drift, zero overshoot`, () => {
        const games = runMany(mode, n, seedFamily(0, N), { keepEvents: true });
        const r = auditMechanism(games);
        // A zero-violation count on zero events is not a pass, it is an unrun audit.
        expect(r.conversions, 'nothing was converted — the audit measured nothing').toBeGreaterThan(200);
        expect(r.mispriced, `${mode} ${n}P: ${r.mispriced} of ${r.conversions} cuts were mispriced`).toBe(0);
        expect(r.dialDrift, 'a conversion did not move the dial by its own value').toBe(0);
        expect(r.overshoot, 'an action took a pawn past the Close').toBe(0);
        // …and the brake has to actually engage, or the ladder is a decoration nobody ever climbs.
        expect(r.priceRises, `${mode} ${n}P: the price never rose`).toBeGreaterThan(games.length * 0.5);
      });
    }
  }
});

describe('the dial is a commons, not a personal escalator', () => {
  /**
   * THE DESIGN'S CENTRAL CLAIM, and the cheapest thing to check.
   *
   * If every seat's k-th conversion cost the same as every other seat's k-th conversion, then what
   * you pay depends only on what YOU have banked — the "shared" dial would be an escalator wearing a
   * hat, and the game would have no rivalrous resource at all. Non-zero variance within a game is
   * what proves rivals' banking is reaching your wallet.
   */
  for (const n of [3, 4]) {
    it(`${n}P: seats pay different prices for the same numbered conversion`, () => {
      const games = runMany('open', n, seedFamily(0, N), { keepEvents: true });
      for (const k of [0, 1]) {
        const v = kthCutPriceVariance(games, k);
        expect(v.samples, `k=${k}: too few seats reached conversion ${k + 1}`).toBeGreaterThan(100);
        expect(v.variance, `k=${k}: variance ${v.variance.toFixed(3)} — the commons is decoration`)
          .toBeGreaterThan(0.05);
      }
    });
  }
});

describe('the control arms lose', () => {
  /**
   * A control that does not lose means the belief it disables was doing nothing, and the mechanism
   * it was built to validate is not load-bearing. Both arms are DISABLED BELIEFS, not disabled
   * actions, so a byte-identical result would mean the control is broken rather than strict.
   */
  it('a bot blind to rivals banking is beaten by one that is not', () => {
    // RIVAL-BLIND assumes the dial only ever moves when IT cuts, so it plans its conversions against
    // a price that will not exist. If this arm holds its own, the dial is not shared.
    let blindWins = 0;
    let games = 0;
    for (const seed of seedFamily(0, 200)) {
      const r = runMany('open', 2, [seed], { handicaps: [{ rivalBlind: true }, undefined] })[0];
      if (r.winner === 0) blindWins++;
      games++;
    }
    const rate = blindWins / games;
    expect(rate, `rival-blind won ${(rate * 100).toFixed(0)}% — the dial is not a commons`).toBeLessThan(0.42);
  });

  it('a bot forbidden from converting until the endgame loses clearly', () => {
    let scores = 0;
    let rivals = 0;
    for (const seed of seedFamily(1, 150)) {
      const r = runMany('open', 2, [seed], { handicaps: [{ noCutUntil: 12 }, undefined] })[0];
      scores += r.totals[0];
      rivals += r.totals[1];
    }
    const gap = (rivals - scores) / 150;
    expect(gap, `hoarding cost only ${gap.toFixed(2)} — conversion timing does not matter`)
      .toBeGreaterThan(1.5);
  });

  it('the controls are genuinely different runs, not the same run relabelled', () => {
    // Byte-identical numbers between a control and its treatment mean the flag never reached the
    // decision — a broken control, not a strict one.
    const treated = runMany('open', 2, seedFamily(2, 60));
    const control = runMany('open', 2, seedFamily(2, 60), { handicaps: [{ rivalBlind: true }, undefined] });
    const same = treated.filter((g, i) => g.totals.join() === control[i].totals.join()).length;
    expect(same, 'every control game matched its treatment exactly — the handicap did nothing')
      .toBeLessThan(treated.length * 0.75);
  });

  it('a bot forbidden from cutting really never cuts', () => {
    // Control hygiene: assert at game end that the disabled action was never taken.
    for (const seed of seedFamily(0, 20)) {
      const s = createState('open', seed, 2);
      let guard = 0;
      let cutsBySeat0 = 0;
      while (!s.over && guard++ < 400) {
        const seat = actingSeat(s);
        if (seat < 0) break;
        const a = choose(s, seat, tierOf('cutter'), seed, seat === 0 ? { noCutUntil: 12 } : {});
        if (a < 0) break;
        const before = s.players[0].lustre;
        if (!applyPly(s, a)) break;
        if (seat === 0 && s.players[0].lustre > before && s.close - s.players[0].pawn > 20) cutsBySeat0++;
      }
      expect(cutsBySeat0, 'the handicapped seat converted while it was forbidden to').toBe(0);
    }
  });
});

describe('the rules never break their own caps', () => {
  it('across whole games, no cap is ever exceeded', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      for (const seed of seedFamily(0, 25)) {
        const s = createState(mode, seed, 4);
        let guard = 0;
        while (!s.over && guard++ < 400) {
          const seat = actingSeat(s);
          if (seat < 0) break;
          const a = choose(s, seat, tierOf('cutter'), seed);
          if (a < 0 || !applyPly(s, a)) break;
          for (const p of s.players) {
            expect(roughCount(p), `${mode}: bench over cap`).toBeLessThanOrEqual(MODES[mode].roughCap);
            expect(handSize(p), `${mode}: hand over cap`).toBeLessThanOrEqual(HAND_CAP);
            expect(p.shelf.length).toBeLessThanOrEqual(SHELF_CAP);
            expect(p.pawn).toBeLessThanOrEqual(s.close);
            for (const v of pips(p)) expect(v).toBeLessThanOrEqual(PIP_CAP);
            expect(p.patrons.length).toBeLessThanOrEqual(MODES[mode].patronCap);
          }
          for (const v of s.pool) expect(v).toBeGreaterThanOrEqual(0);
          expect(s.opalPool).toBeGreaterThanOrEqual(0);
          for (const v of s.tailings) expect(v).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});

describe('the price ladder is a total function', () => {
  /**
   * Written as arithmetic rather than as a literal array on purpose. An array runs out, returns
   * `undefined`, becomes NaN inside a tick cost and desyncs two peers in silence while every test
   * stays green — so it is exercised far past any band a real game reaches.
   */
  it('is finite, monotone and defined for every band up to 64', () => {
    for (const tail of [2, 3]) {
      let last = -Infinity;
      for (let b = 0; b <= 64; b++) {
        const p = stepPrice(b, tail);
        expect(Number.isFinite(p), `band ${b} tail ${tail} is not finite`).toBe(true);
        expect(p).toBeGreaterThan(0);
        expect(p, `band ${b} is cheaper than band ${b - 1}`).toBeGreaterThanOrEqual(last);
        last = p;
      }
    }
    expect(stepPrice(-5)).toBe(stepPrice(0));
    expect(stepPrice(0)).toBe(2);
    expect(stepPrice(6)).toBe(8);
    expect(stepPrice(7, 2)).toBe(10);
    expect(stepPrice(7, 3), 'Dry Lode climbs faster past the sixth band').toBe(11);
  });

  it('the price a player is quoted is the price they are charged', () => {
    // The number on the button and the number the rules take must be the same number — a screen that
    // quotes a stale price is a screen that lies about the only decision in the game.
    for (const seed of seedFamily(0, 30)) {
      const s = createState('open', seed, 3);
      let guard = 0;
      while (!s.over && guard++ < 300) {
        const seat = actingSeat(s);
        if (seat < 0) break;
        const quoted = cutPrice(s);
        expect(quoted).toBe(stepPrice(Math.floor(s.dial / bandOf(s)), s.mode.tailStep));
        const a = choose(s, seat, tierOf('cutter'), seed);
        if (a < 0) break;
        const wasCut = legalActions(s).includes(a) && (a >>> 19) % 8 === V_CUT;
        const before = s.players[seat].pawn;
        if (!applyPly(s, a)) break;
        if (wasCut) expect(s.players[seat].pawn - before, 'charged a different price than quoted').toBe(quoted);
      }
    }
  });
});

describe('the opening is a decision, not a script', () => {
  /**
   * If one action is far and away the best on the first ply of every game, the opening is a cutscene.
   * Measured as: at least two distinct actions land within 15% of the best move's value.
   */
  it('several opening moves are close to best', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      let contested = 0;
      const seeds = seedFamily(0, 40);
      for (const seed of seeds) {
        const s = createState(mode, seed, 3);
        const seat = actingSeat(s);
        const actions = legalActions(s);
        expect(actions.length, `${mode}: no opening moves`).toBeGreaterThan(3);
        const tier = tierOf('cutter');
        const best = choose(s, seat, tier, seed);
        expect(best).toBeGreaterThanOrEqual(0);
        // Count how many distinct actions are near-best by replaying the chooser over subsets.
        const values = actions.map((a) => {
          const t = createState(mode, seed, 3);
          return applyPly(t, a) ? scoreOf(t, seat) : -Infinity;
        });
        const top = Math.max(...values);
        const near = values.filter((v) => v > -Infinity && v >= top - Math.abs(top) * 0.15 - 1).length;
        if (near >= 2) contested++;
      }
      expect(contested / seeds.length, `${mode}: the opening is scripted`).toBeGreaterThan(0.8);
    }
  });
});

const scoreOf = (s: ReturnType<typeof createState>, seat: number): number => {
  const p = s.players[seat];
  const pip = pips(p);
  return p.lustre * 10 + (pip[0] + pip[1] + pip[2] + pip[3]) * 2 + handSize(p);
};

describe('the mode-specific rules are the ones that fired', () => {
  it('Dry Lode destroys grit and Open Wheel does not', () => {
    const dry = runMany('dry', 3, seedFamily(0, 60));
    const open = runMany('open', 3, seedFamily(0, 60));
    expect(meanOf(dry.map((g) => g.verbCounts[4] ?? 0)), 'PAN never happened').toBeGreaterThan(1);
    expect(meanOf(open.map((g) => g.verbCounts[4] ?? 0)), 'Open Wheel has no PAN verb').toBe(0);
  });

  it('Commission has no CUT verb at all', () => {
    const games = runMany('commission', 3, seedFamily(0, 60));
    expect(meanOf(games.map((g) => g.verbCounts[V_CUT] ?? 0))).toBe(0);
    expect(meanOf(games.map((g) => g.patronsTaken)), 'nothing scores in Commission but Patrons')
      .toBeGreaterThan(3);
  });
});
