/**
 * smoke.test.ts — the objective must be bot-completable before any balance number means anything.
 * A sim whose runs all end in a stall is a broken loop, not an imbalance, and every downstream
 * metric would be measuring the stall.
 */

import { describe, expect, it } from 'vitest';
import { MODE_IDS } from '../src/modes';
import { actingSeat, applyPly, createState, legalActions, replay, standings, type PlyEvent } from '../src/rules';
import { choose, tierOf } from '../src/bot';

export function playGame(modeId: string, seed: number, n: number, tierId = 'cutter'): {
  log: number[];
  events: PlyEvent[];
  state: ReturnType<typeof createState>;
} {
  const s = createState(modeId, seed, n);
  const tier = tierOf(tierId);
  const log: number[] = [];
  const events: PlyEvent[] = [];
  let guard = 0;
  while (!s.over && guard++ < 400) {
    const seat = actingSeat(s);
    if (seat < 0) break;
    const a = choose(s, seat, tier, seed);
    if (a < 0) break;
    log.push(a);
    if (!applyPly(s, a, events)) throw new Error(`illegal ply ${a} at ply ${s.ply}`);
  }
  return { log, events, state: s };
}

describe('a game runs to the Close', () => {
  for (const mode of MODE_IDS) {
    for (const n of [2, 3, 4]) {
      it(`${mode} ${n}P terminates and everybody retires`, () => {
        const { state } = playGame(mode, 12345 + n, n);
        expect(state.over, 'the loop stalled — this is a broken game, not a hard one').toBe(true);
        for (const p of state.players) expect(p.pawn).toBe(state.close);
        expect(legalActions(state)).toEqual([]);
      });
    }
  }
});

describe('the log is the whole truth', () => {
  it('replaying the log reproduces the state exactly', () => {
    const { log, state } = playGame('open', 777, 3);
    const again = replay('open', 777, 3, log);
    expect(again.bad).toBeNull();
    expect(standings(again.state)).toEqual(standings(state));
  });

  it('a shuffled log replays identically — the ply is the canonical order', () => {
    const { log, state } = playGame('open', 999, 2);
    const shuffled = log.slice().reverse();
    const again = replay('open', 999, 2, shuffled);
    expect(again.bad).toBeNull();
    expect(standings(again.state)).toEqual(standings(state));
  });
});

describe('somebody actually scores', () => {
  it('the winner has banked something in every mode', () => {
    for (const mode of MODE_IDS) {
      const { state } = playGame(mode, 4242, 3);
      const top = standings(state)[0];
      expect(top.total, `${mode}: nobody scored — the loop is broken`).toBeGreaterThan(0);
    }
  });
});
