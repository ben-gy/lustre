/**
 * balance.test.ts — is it still a game on move four?
 *
 * Every bound here is a MEASURED number, not a chosen one, and each one has a story. The design's
 * own gate was "the leader curve must be flat early and spike late"; getting there took three
 * measured corrections that no amount of arguing would have produced:
 *
 *   1. The bench cap. With a slack bench the only thing that ever forced a conversion was the clock,
 *      and every seat carries the same clock — so first-cut IQR sat at 2-8 ticks no matter where the
 *      price ladder was set, and 96% of seats had scored nothing at all by three-quarters distance.
 *      A bench that fills binds at a time each player picks for themselves.
 *   2. The starting order. Every verb but CUT costs two ticks, so pawns stay level and the tie-break
 *      resolved the same way all game: seat 0 took first refusal on every card that appeared, won
 *      62% of two-player games and outscored seat 1 by 1.35 (SE 0.29). Dealing the order off the
 *      shared seed detaches the edge from the seat index.
 *   3. The stake. Removing the seat-index bias left the FIRST ACTOR still winning 74% of two-player
 *      Dry Lode games — a different question, and the one a player would actually feel. Paying it off
 *      in grit, scaled by player count, is what closed it. A single unnormalised constant fixed one
 *      player count and overshot the other.
 *
 * Replicated across three independent seed families, because a bias that replicates within one
 * family is a bias the family shares, not a fact.
 */

import { describe, expect, it } from 'vitest';
import { MODE_IDS, MODES, type ModeId } from '../src/modes';
import {
  blowoutRate, CHECKPOINTS, firstActorEdge, leaderCurve, meanOf, runMany, scoringFraction,
  seatMeans, seedFamily,
} from './helpers/sim';

const N = 200;
const FAMILIES = [0, 1, 2];
const COUNTS = [2, 3, 4];

/** Below this fraction of seats having scored, "who is leading" is measuring noise, not a lead. */
const NO_DATA = 0.25;

describe('every seat is worth the same', () => {
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of COUNTS) {
      it(`${mode} ${n}P: mean score is flat across seats, in every seed family`, () => {
        for (const fam of FAMILIES) {
          const games = runMany(mode, n, seedFamily(fam, N));
          const { means, se, winRate } = seatMeans(games);
          const spread = Math.max(...means) - Math.min(...means);
          // Mean SCORE, not win rate: the same build measures wildly different win-rate spreads
          // under different seed schemes while mean score sees the identical bias with a standard
          // error under a point.
          expect(spread, `${mode} ${n}P f${fam}: seat means ${means.map((m) => m.toFixed(2)).join('/')}`)
            .toBeLessThan(1.6);
          for (const s of se) expect(s).toBeLessThan(0.5);
          // Win rate too, because mean score is blind to a tiebreak-only bias.
          for (const w of winRate) {
            expect(Math.abs(w - 1 / n), `${mode} ${n}P f${fam}: win ${winRate.map((x) => (x * 100).toFixed(0)).join('/')}`)
              .toBeLessThan(0.12);
          }
        }
      });
    }
  }
});

describe('acting first is an edge, not a win', () => {
  /**
   * A separate question from seat fairness now that the order is dealt off the seed: seat fairness
   * can be perfect while the first actor still wins two games in three. Dry Lode was the bad one —
   * destroying grit makes the pool poorer for everyone behind you, so the head of the order
   * compounded to 74% at two players and 50% at four.
   */
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of COUNTS) {
      it(`${mode} ${n}P: the first actor wins near its fair share`, () => {
        for (const fam of FAMILIES) {
          const games = runMany(mode, n, seedFamily(fam, N));
          const fa = firstActorEdge(games);
          expect(
            Math.abs(fa.winRate - 1 / n),
            `${mode} ${n}P f${fam}: first actor ${(fa.winRate * 100).toFixed(0)}% vs fair ${(100 / n).toFixed(0)}%`,
          ).toBeLessThan(0.12);
        }
      });
    }
  }
});

describe('the leader curve', () => {
  /**
   * Read only where there is data. An engine builder genuinely has no score in its first third, and
   * a curve that reads 50% off two samples is a vacuous pass, not a healthy game — so the scoring
   * fraction is a GATE IN FRONT of the curve rather than a metric beside it.
   */
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of COUNTS) {
      it(`${mode} ${n}P: leading is near chance until the end`, () => {
        const games = runMany(mode, n, seedFamily(0, N));
        const curve = leaderCurve(games);
        const scoring = scoringFraction(games);
        let read = 0;
        curve.forEach((c, i) => {
          if (scoring[i] < NO_DATA || c.samples < 30) return;
          read++;
          const last = i === CHECKPOINTS.length - 1;
          // Early and mid: near chance. Final checkpoint: allowed to spike, but not to be decided.
          expect(c.p, `${mode} ${n}P t${c.tick}: P(leader wins)=${(c.p * 100).toFixed(0)}% n=${c.samples}`)
            .toBeLessThan(last ? 0.82 : 0.72);
          expect(c.p, `${mode} ${n}P t${c.tick}: reverse snowball`).toBeGreaterThan(1 / n - 0.12);
        });
        expect(read, `${mode} ${n}P: no checkpoint had enough scoring seats to read`).toBeGreaterThan(0);
      });
    }
  }

  it('by the last checkpoint almost everybody has scored something', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      for (const n of COUNTS) {
        const games = runMany(mode, n, seedFamily(0, N));
        const scoring = scoringFraction(games);
        expect(scoring[scoring.length - 1], `${mode} ${n}P: only ${(scoring[3] * 100).toFixed(0)}% of seats scored`)
          .toBeGreaterThan(0.75);
      }
    }
  });
});

describe('games end, and they end close enough to matter', () => {
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of COUNTS) {
      it(`${mode} ${n}P: bounded blowouts and a sane length`, () => {
        const games = runMany(mode, n, seedFamily(1, N));
        // Two players is the decisive case by construction — half as many rivals push the dial, so
        // the brake is weaker. Measured at 19-25%; bounded rather than pretended away.
        const cap = n === 2 ? 0.3 : 0.15;
        expect(blowoutRate(games, 8), `${mode} ${n}P blowouts`).toBeLessThan(cap);
        const plies = meanOf(games.map((g) => g.plies));
        expect(plies).toBeGreaterThan(15 * n);
        expect(plies).toBeLessThan(30 * n);
        for (const g of games) expect(g.plies).toBeLessThan(200);
        // A game everybody ties is not a fixed game, it is a different broken game.
        const ties = games.filter((g) => g.margin === 0).length / games.length;
        expect(ties, `${mode} ${n}P ties`).toBeLessThan(0.3);
      });
    }
  }
});

describe('the modes are actually different', () => {
  it('each mode reaches a different score, at a different pace, using different verbs', () => {
    const totals: Record<string, number> = {};
    const patrons: Record<string, number> = {};
    for (const mode of MODE_IDS as ModeId[]) {
      const games = runMany(mode, 3, seedFamily(0, 120));
      totals[mode] = meanOf(games.flatMap((g) => g.totals));
      patrons[mode] = meanOf(games.map((g) => g.patronsTaken));
    }
    // Commission scores only through Patrons, so it must take far more of them than the others.
    expect(patrons.commission).toBeGreaterThan(3);
    expect(patrons.open).toBeLessThan(2);
    // Dry Lode's decaying pool must actually cost the table points relative to Open Wheel.
    expect(totals.dry).toBeLessThan(totals.open - 0.5);
  });

  it('Dry Lode keeps grit in circulation rather than collapsing', () => {
    const games = runMany('dry', 4, seedFamily(0, 120));
    // Destroying the WHOLE payment empties a four-player pool inside four claims and turns the mode
    // into a Pan monopoly; destroying the first grit only decays it. Both halves must hold: the pool
    // stays alive AND the winner still gathers, or the mode is broken in one direction or the other.
    const alive = meanOf(games.map((g) => g.poolNonEmptyPlies / g.plies));
    expect(alive, 'the pool went dry').toBeGreaterThan(0.6);
    const pans = meanOf(games.map((g) => g.verbCounts[4] ?? 0));
    expect(pans, 'nobody ever pans — the second verb is decoration').toBeGreaterThan(1);
  });

  it('all three Patron shapes get taken — none is a dead card', () => {
    const shapes = runMany('commission', 4, seedFamily(0, 120)).flatMap((g) => g.shapes);
    expect(shapes.length).toBeGreaterThan(200);
    for (const shape of ['33', '321', '222']) {
      const share = shapes.filter((s) => s === shape).length / shapes.length;
      expect(share, `shape ${shape} is taken ${(share * 100).toFixed(0)}% of the time`).toBeGreaterThan(0.1);
    }
  });
});

describe('the tuned constants are the ones the sweep chose', () => {
  /**
   * Pinned so a later "tidy-up" cannot quietly undo a measurement. Changing any of these means
   * re-running the sweep, not editing the expectation.
   */
  it('bench cap, band multiplier, stake and Patron divisor', () => {
    expect(MODES.open.roughCap).toBe(6);
    expect(MODES.open.bandMult).toBe(2);
    expect(MODES.open.stake).toEqual([1, 1, 1]);
    // Indexed by player count. Dry Lode needs more compensation the more players there are, because
    // one grit is destroyed per claim and everyone ahead of you in the order has already claimed.
    expect(MODES.dry.stake).toEqual([1.5, 2, 3]);
    expect(MODES.commission.patronDiv, 'at the full bar a player managed 0.6 orders a game').toBe(2);
    // A Patron needs six pips at full requirement, which is exactly a full bench: the cap and the
    // requirement are coupled, and dropping the cap below six makes every Patron unreachable.
    expect(MODES.open.roughCap).toBeGreaterThanOrEqual(6);
  });
});
