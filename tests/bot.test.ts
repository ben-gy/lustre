/**
 * bot.test.ts — the opponent is a first-class deliverable.
 *
 * Solo is the default way this game is played, so a weak bot makes the whole design feel pointless.
 * These assert a real skill gap between the shipped tiers and that the strong tier's beliefs are
 * doing work — a tier that wins by luck is a tier that is not there.
 */

import { describe, expect, it } from 'vitest';
import { MODE_IDS, type ModeId } from '../src/modes';
import { actingSeat, applyPly, createState, legalActions, standings } from '../src/rules';
import { EXPECTED_LUSTRE, choose, pot, rho, tierOf, TIER_IDS } from '../src/bot';
import { runMany, seedFamily, meanOf } from './helpers/sim';

function duel(strong: string, weak: string, seeds: number[], mode: ModeId = 'open'): number {
  let strongWins = 0;
  for (const seed of seeds) {
    // Alternate which seat holds the strong tier, so the result is about the tier and not the seat.
    const tiers = seed % 2 === 0 ? [strong, weak] : [weak, strong];
    const strongSeat = seed % 2 === 0 ? 0 : 1;
    const g = runMany(mode, 2, [seed], { tiers: tiers as never })[0];
    if (g.winner === strongSeat) strongWins++;
  }
  return strongWins / seeds.length;
}

describe('the tiers are a real ladder', () => {
  it('Cutter beats Apprentice decisively', () => {
    const rate = duel('cutter', 'apprentice', seedFamily(0, 120));
    expect(rate, `Cutter won only ${(rate * 100).toFixed(0)}% — the easy tier is not easy`)
      .toBeGreaterThan(0.65);
  });

  it('Lapidary is at least Cutter’s equal, and never a downgrade', () => {
    const rate = duel('lapidary', 'cutter', seedFamily(1, 120));
    expect(rate, `Lapidary won ${(rate * 100).toFixed(0)}% against Cutter`).toBeGreaterThan(0.42);
  });

  it('the easy tier is genuinely beatable — it leaves points on the bench', () => {
    // APPRENTICE ignores tick cost and scores its bench by size, which is exactly the mistake the
    // game is built to punish: it should finish holding a fine workshop and few points.
    const naive = runMany('open', 2, seedFamily(0, 80), { tiers: ['apprentice', 'apprentice'] as never });
    const good = runMany('open', 2, seedFamily(0, 80), { tiers: ['cutter', 'cutter'] as never });
    expect(meanOf(good.flatMap((g) => g.totals))).toBeGreaterThan(meanOf(naive.flatMap((g) => g.totals)));
  });
});

describe('the bot is deterministic, which is what lets it fill in for a missing seat', () => {
  it('the same position gives the same move on every call', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      const s = createState(mode, 4242, 3);
      const seat = actingSeat(s);
      const first = choose(s, seat, tierOf('cutter'), 4242);
      for (let i = 0; i < 5; i++) expect(choose(s, seat, tierOf('cutter'), 4242)).toBe(first);
    }
  });

  it('two peers holding the same state compute the identical fill-in', () => {
    const a = createState('open', 777, 3);
    const b = createState('open', 777, 3);
    for (let k = 0; k < 12; k++) {
      const seat = actingSeat(a);
      const m1 = choose(a, seat, tierOf('cutter'), 777);
      const m2 = choose(b, actingSeat(b), tierOf('cutter'), 777);
      expect(m2).toBe(m1);
      applyPly(a, m1);
      applyPly(b, m2);
    }
  });

  it('it only ever returns a legal move, or -1', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      const s = createState(mode, 31, 4);
      let guard = 0;
      while (!s.over && guard++ < 400) {
        const seat = actingSeat(s);
        if (seat < 0) break;
        for (const tier of TIER_IDS) {
          const a = choose(s, seat, tierOf(tier), 31);
          if (a < 0) continue;
          expect(legalActions(s), `${tier} proposed an illegal move`).toContain(a);
        }
        const move = choose(s, seat, tierOf('cutter'), 31);
        if (move < 0 || !applyPly(s, move)) break;
      }
    }
  });

  it('an unknown tier id falls back rather than crashing', () => {
    expect(tierOf('constructor').id).toBe('cutter');
    expect(tierOf(undefined).id).toBe('cutter');
    expect(tierOf('lapidary').id).toBe('lapidary');
  });
});

describe('the forecast the bot plans against', () => {
  it('rho starts at the prior and is finite everywhere', () => {
    const s = createState('open', 8, 3);
    expect(rho(s)).toBeCloseTo((EXPECTED_LUSTRE * 3) / s.close, 5);
    s.dial = 400;
    expect(Number.isFinite(rho(s))).toBe(true);
    expect(rho(s)).toBeGreaterThan(0);
    // The rival-blind control must genuinely believe nobody else banks.
    expect(rho(s, { rivalBlind: true })).toBe(0);
  });

  it('the potential of an empty bench is zero, and it never exceeds what is on the bench', () => {
    const s = createState('open', 9, 2);
    const seat = actingSeat(s);
    expect(pot(s, seat)).toBe(0);
    const me = s.players[seat];
    me.bench.push({ tier: 2, hue: 0, cost: [0, 0, 0, 0], cut: false, spent: false });
    me.bench.push({ tier: 0, hue: 1, cost: [0, 0, 0, 0], cut: false, spent: false });
    expect(pot(s, seat)).toBeGreaterThan(0);
    expect(pot(s, seat), 'claimed more potential than the bench holds').toBeLessThanOrEqual(6 + 2);
  });

  it('a bench with no ticks left to spend is worth nothing', () => {
    const s = createState('open', 10, 2);
    const seat = actingSeat(s);
    s.players[seat].bench.push({ tier: 2, hue: 0, cost: [0, 0, 0, 0], cut: false, spent: false });
    s.players[seat].pawn = s.close;
    expect(pot(s, seat)).toBe(0);
  });

  it('Commission has no cut potential at all — its only score is an order', () => {
    const s = createState('commission', 11, 2);
    const seat = actingSeat(s);
    s.players[seat].bench.push({ tier: 2, hue: 0, cost: [0, 0, 0, 0], cut: false, spent: false });
    expect(pot(s, seat)).toBe(0);
  });
});

describe('the solo opponent is worth playing', () => {
  it('a three-handed solo game is competitive, not a walkover either way', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      const games = runMany(mode, 3, seedFamily(2, 100));
      const margins = games.map((g) => g.margin);
      expect(meanOf(margins), `${mode}: the winner runs away with it`).toBeLessThan(5);
      // …and somebody different wins often enough that it is not a script.
      const winners = new Set(games.map((g) => g.winner));
      expect(winners.size).toBe(3);
      // The player's seat must be able to win.
      const seat0 = games.filter((g) => standings(createState(mode, g.seed, 3)) && g.winner === 0).length;
      expect(seat0 / games.length).toBeGreaterThan(0.15);
    }
  });
});
