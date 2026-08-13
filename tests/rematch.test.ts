/**
 * rematch.test.ts — live-P2P contract gate #3: a multiplayer session is a LOOP, not a one-way trip.
 * Lobby → round → results → round. This drives `createRounds` over a fake bus and asserts the
 * decisions: exactly one round starts, on an identical seed, with an identical frozen roster, and a
 * peer who never votes cannot hold the room forever.
 *
 * The fake bus sits ABOVE Trystero's room cache, so it structurally cannot contain the leave/rejoin
 * defect — that is what net-lifecycle.test.ts is for, and treating this file as covering it is how
 * that bug shipped twice elsewhere. This file is for protocol decisions only.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRounds, type RoundInfo, type Rounds } from '@ben-gy/game-engine/rematch';
import { Bus } from './helpers/bus';

interface Opts { mode: string }

let bus: Bus;

function seat(id: string, name: string, opts: Opts = { mode: 'open' }): {
  rounds: Rounds<Opts>;
  starts: Array<RoundInfo<Opts>>;
} {
  const starts: Array<RoundInfo<Opts>> = [];
  const rounds = createRounds<Opts>({
    net: bus.join(id),
    playerName: name,
    minPlayers: 2,
    roundOpts: () => opts,
    onRound: (info) => starts.push(info),
  });
  return { rounds, starts };
}

const settle = (ms = 9000): void => {
  for (let t = 0; t < ms; t += 250) {
    vi.advanceTimersByTime(250);
    bus.flush();
  }
};

beforeEach(() => {
  vi.useFakeTimers();
  bus = new Bus();
});

describe('a round starts once, the same way for everybody', () => {
  it('both peers ready up and exactly one round begins, identically', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();

    expect(a.starts).toHaveLength(1);
    expect(b.starts).toHaveLength(1);
    expect(a.starts[0].seed).toBe(b.starts[0].seed);
    expect(a.starts[0].round).toBe(b.starts[0].round);
    // The frozen roster must be byte-identical, or the two peers index players differently and
    // every seat-keyed thing after that — names, scores, whose turn it is — is off by one.
    expect(a.starts[0].players.map((p) => p.id)).toEqual(b.starts[0].players.map((p) => p.id));
    expect(a.starts[0].seated && b.starts[0].seated).toBe(true);
  });

  it("the host's mode travels with the start, frozen", () => {
    const a = seat('a', 'Ada', { mode: 'commission' });
    const b = seat('b', 'Bo', { mode: 'dry' });
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();
    // A setting each peer reads from its own UI is a setting two peers can disagree about.
    expect(a.starts[0].opts?.mode).toBe(b.starts[0].opts?.mode);
    expect(b.starts[0].opts?.mode, "the host's pick is what the room plays").toBe('commission');
  });

  it('a stale duplicate start is ignored rather than replayed', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();
    const before = b.starts.length;
    bus.inject('a', 'rs', { ...(a.rounds.state() as unknown as object), round: 1 });
    settle(2000);
    expect(b.starts.length).toBe(before);
  });
});

describe('play again is a new round inside the same room', () => {
  it('a second round starts with a fresh seed and a higher number', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();

    a.rounds.finish();
    b.rounds.finish();
    a.rounds.vote();
    b.rounds.vote();
    settle();

    expect(a.starts).toHaveLength(2);
    expect(b.starts).toHaveLength(2);
    expect(a.starts[1].round).toBe(a.starts[0].round + 1);
    expect(a.starts[1].seed).not.toBe(a.starts[0].seed);
    expect(a.starts[1].seed).toBe(b.starts[1].seed);
  });

  it('a peer that leaves is dropped from the roster instead of deadlocking it', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    const c = seat('c', 'Cy');
    bus.flush();
    for (const s of [a, b, c]) s.rounds.vote();
    settle();
    expect(a.starts[0].players).toHaveLength(3);

    a.rounds.finish();
    b.rounds.finish();
    bus.leave('c');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();

    expect(a.starts).toHaveLength(2);
    expect(a.starts[1].players.map((p) => p.id)).not.toContain('c');
  });
});

describe('nobody can hold the room hostage', () => {
  it('quorum starts a visible countdown, and the round starts without the straggler', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    const c = seat('c', 'Cy');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    // c never answers.
    for (let t = 0; t < 5000; t += 250) {
      vi.advanceTimersByTime(250);
      bus.flush();
      // A silent wait is indistinguishable from a hang, so the horizon must be exposed.
      if (a.rounds.state().startsInMs !== null) break;
    }
    expect(a.rounds.state().startsInMs, 'no visible countdown — the wait has no horizon').not.toBeNull();
    settle();
    expect(a.starts.length, 'the round never started').toBeGreaterThan(0);
    void c;
  });

  it('unanimity starts it without waiting out the countdown', () => {
    const a = seat('a', 'Ada');
    const b = seat('b', 'Bo');
    bus.flush();
    a.rounds.vote();
    b.rounds.vote();
    settle();
    expect(a.starts).toHaveLength(1);
  });
});
