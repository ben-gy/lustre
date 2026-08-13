/**
 * rng.test.ts — the P2P-sync invariant. Two peers holding the same seed must build the same world,
 * or every multiplayer session desyncs on the first card.
 *
 * In Lustre this is load-bearing in a way it is not in a host-authoritative game: there IS no host,
 * so nothing corrects a divergence. The seed is the entire agreement.
 */

import { describe, expect, it } from 'vitest';
import { makeRng, shuffle } from '@ben-gy/game-engine/rng';
import { MODE_IDS, type ModeId } from '../src/modes';
import { actingSeat, applyPly, createState, digest, replay, standings } from '../src/rules';
import { choose, tierOf } from '../src/bot';

describe('the generator itself', () => {
  it('is a pure function of its seed', () => {
    const a = makeRng(1234);
    const b = makeRng(1234);
    for (let i = 0; i < 500; i++) expect(a()).toBe(b());
  });

  it('gives different streams for different seeds', () => {
    const a = makeRng(1);
    const b = makeRng(2);
    let same = 0;
    for (let i = 0; i < 200; i++) if (a() === b()) same++;
    expect(same).toBeLessThan(3);
  });

  it('shuffles identically from the same seed and does not lose cards', () => {
    const src = Array.from({ length: 56 }, (_, i) => i);
    const x = shuffle(makeRng(77), src);
    const y = shuffle(makeRng(77), src);
    expect(x).toEqual(y);
    expect([...x].sort((a, b) => a - b)).toEqual(src);
  });
});

describe('two peers deal the same table', () => {
  for (const mode of MODE_IDS as ModeId[]) {
    it(`${mode}: identical decks, Lode, Patrons, order and stake`, () => {
      for (const seed of [1, 999, 0xdeadbeef]) {
        for (const n of [2, 3, 4]) {
          const a = createState(mode, seed, n);
          const b = createState(mode, seed, n);
          expect(digest(a)).toBe(digest(b));
          expect(a.lode).toEqual(b.lode);
          expect(a.patronsUp).toEqual(b.patronsUp);
          expect(a.decks.map((d) => d.length)).toEqual(b.decks.map((d) => d.length));
          expect(a.players.map((p) => p.arrival)).toEqual(b.players.map((p) => p.arrival));
          expect(a.players.map((p) => p.grit)).toEqual(b.players.map((p) => p.grit));
        }
      }
    });
  }

  it('a different seed deals a different table', () => {
    expect(digest(createState('open', 1, 3))).not.toBe(digest(createState('open', 2, 3)));
  });

  it('the whole round replays to the same digest on both sides, in any datagram order', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      const seed = 31337;
      const s = createState(mode, seed, 3);
      const log: number[] = [];
      let guard = 0;
      while (!s.over && guard++ < 400) {
        const seat = actingSeat(s);
        if (seat < 0) break;
        const a = choose(s, seat, tierOf('cutter'), seed);
        if (a < 0) break;
        log.push(a);
        applyPly(s, a);
      }
      // The peer that received the same actions out of order must land in the same place.
      const scrambled = [...log].sort(() => 0.5 - ((log.length % 7) / 7));
      const other = replay(mode, seed, 3, scrambled.reverse());
      expect(other.bad).toBeNull();
      expect(digest(other.state), `${mode}: peers diverged`).toBe(digest(s));
      expect(standings(other.state)).toEqual(standings(s));
    }
  });

  it('nothing in a round depends on Math.random', () => {
    // A single unseeded call anywhere in the rules would desync every room, silently.
    const real = Math.random;
    Math.random = () => {
      throw new Error('Math.random reached the rules — every peer would deal a different table');
    };
    try {
      for (const mode of MODE_IDS as ModeId[]) {
        const s = createState(mode, 5150, 4);
        let guard = 0;
        while (!s.over && guard++ < 400) {
          const seat = actingSeat(s);
          if (seat < 0) break;
          const a = choose(s, seat, tierOf('cutter'), 5150);
          if (a < 0 || !applyPly(s, a)) break;
        }
        expect(s.over).toBe(true);
      }
    } finally {
      Math.random = real;
    }
  });
});
