/**
 * simcost.test.ts — the bot has to move inside a budget on a phone, and the suite has to finish.
 *
 * This exists because it caught a real one: a single configuration took SIX MINUTES for two hundred
 * games while every other configuration took under two seconds. A per-move ceiling turns "the sim
 * felt slow" into a specific, actionable number, and it is the same ceiling a player feels when it
 * is their turn to wait for the opponent.
 */

import { describe, expect, it } from 'vitest';
import { MODE_IDS, type ModeId } from '../src/modes';
import { actingSeat, applyPly, createState, legalActions } from '../src/rules';
import { choose, tierOf } from '../src/bot';
import { runMany, seedFamily } from './helpers/sim';

describe('a move is decided quickly enough to feel instant', () => {
  for (const mode of MODE_IDS as ModeId[]) {
    for (const n of [2, 4]) {
      it(`${mode} ${n}P: the worst single move stays under 120ms`, () => {
        let worst = 0;
        let worstBranch = 0;
        for (const seed of seedFamily(0, 12)) {
          const s = createState(mode, seed, n);
          const tier = tierOf('cutter');
          let guard = 0;
          while (!s.over && guard++ < 400) {
            const seat = actingSeat(s);
            if (seat < 0) break;
            worstBranch = Math.max(worstBranch, legalActions(s).length);
            const t0 = performance.now();
            const a = choose(s, seat, tier, seed);
            worst = Math.max(worst, performance.now() - t0);
            if (a < 0 || !applyPly(s, a)) break;
          }
        }
        expect(worst, `${mode} ${n}P worst move ${worst.toFixed(1)}ms, branch ${worstBranch}`).toBeLessThan(120);
        // The branching factor is the thing that actually blows up, so bound it directly rather
        // than only bounding the symptom.
        expect(worstBranch, `${mode} ${n}P branch ${worstBranch}`).toBeLessThan(260);
      });
    }
  }
});

describe('the whole balance sim stays inside a normal test run', () => {
  it('two hundred games of the heaviest configuration finish quickly', () => {
    const t0 = Date.now();
    runMany('open', 4, seedFamily(0, 200));
    const ms = Date.now() - t0;
    expect(ms, `open 4P x200 took ${(ms / 1000).toFixed(1)}s`).toBeLessThan(25_000);
  });
});
