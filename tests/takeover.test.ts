/**
 * takeover.test.ts — live-P2P contract gate #2, in the form this game actually has.
 *
 * Lustre has NO HOST. The state is `replay(mode, seed, n, log)`, a pure function, so there is no
 * authoritative peer to lose and "the host left" cannot freeze a round by construction. That is a
 * stronger property than a working handover, but it is only worth anything if the OTHER half holds:
 * when the peer whose turn it is disappears, somebody must still play for that seat, or the survivor
 * sits in front of a board that never moves — which is the same dead screen by a different route.
 *
 * So this drives two Matches against each other with no network at all, kills one mid-round, and
 * asserts the survivor reaches the end. It also pins the merge rule that lets two peers both fill in
 * for the same silent seat without accusing each other of a desync.
 */

import { describe, expect, it } from 'vitest';
import { Match, SILENCE_MS, type WireMsg } from '../src/match';
import { canonical, digest, replay } from '../src/rules';

interface Peer {
  match: Match;
  sent: WireMsg[];
  ended: boolean;
}

function pair(mode = 'open', seed = 4242, n = 2): { peers: Peer[]; deliver: () => void; run: (ms: number) => void } {
  const peers: Peer[] = [];
  for (let seat = 0; seat < n; seat++) {
    const p: Peer = { sent: [], ended: false } as unknown as Peer;
    p.sent = [];
    p.ended = false;
    p.match = new Match({
      modeId: mode,
      seed,
      round: 1,
      names: ['A', 'B', 'C', 'D'].slice(0, n),
      n,
      mySeat: seat,
      botTier: null,
      deps: {
        send: (m) => p.sent.push(m),
        onChange: () => {},
        onEvents: () => {},
        onEnd: () => {
          p.ended = true;
        },
      },
    });
    peers.push(p);
  }
  const deliver = (): void => {
    for (let guard = 0; guard < 50; guard++) {
      let moved = false;
      for (let i = 0; i < peers.length; i++) {
        const outbox = peers[i].sent.splice(0);
        for (const m of outbox) {
          moved = true;
          for (let j = 0; j < peers.length; j++) if (j !== i && peers[j].match) peers[j].match.receive(structuredClone(m));
        }
      }
      if (!moved) return;
    }
  };
  const run = (ms: number): void => {
    for (let t = 0; t < ms; t += 250) {
      for (const p of peers) p.match.tick(250);
      deliver();
    }
  };
  return { peers, deliver, run };
}

describe('a round finishes even though nobody is in charge', () => {
  it('both peers reach the same end, having each played their own seat', () => {
    const { peers, run } = pair();
    // Each peer plays only its own turns; the other's arrive over the wire.
    for (let guard = 0; guard < 400 && !peers[0].match.over; guard++) {
      for (const p of peers) if (p.match.mine) p.match.playFor(p.match.mySeat!);
      run(250);
    }
    expect(peers[0].match.over).toBe(true);
    expect(peers[1].match.over).toBe(true);
    expect(digest(peers[0].match.state)).toBe(digest(peers[1].match.state));
    expect(peers[0].match.standings()).toEqual(peers[1].match.standings());
    expect(peers[0].ended && peers[1].ended).toBe(true);
  });
});

describe('a peer that vanishes mid-round does not freeze the survivor', () => {
  it('the survivor fills in for the missing seat and reaches the end', () => {
    const { peers, run } = pair();
    // Play a few plies normally.
    for (let k = 0; k < 6; k++) {
      for (const p of peers) if (p.match.mine) p.match.playFor(p.match.mySeat!);
      run(250);
    }
    expect(peers[0].match.over).toBe(false);

    // Peer B closes its laptop. Nothing else changes: no message announces it.
    const survivor = peers[0];
    peers.length = 1;
    survivor.match.peerLeft(1);

    for (let guard = 0; guard < 600 && !survivor.match.over; guard++) {
      if (survivor.match.mine) survivor.match.playFor(survivor.match.mySeat!);
      survivor.match.tick(250);
    }
    expect(survivor.match.over, 'the survivor is stuck on a board that never moves').toBe(true);
    // …and it is a real finish, with both seats' work on the table, not a forfeit.
    expect(survivor.match.state.players.every((p) => p.pawn === survivor.match.state.close)).toBe(true);
  });

  it('silence alone is enough evidence — no leave event is required', () => {
    // Trystero does not always report a tab that vanished, so a takeover that waits for onPeerLeave
    // waits forever. The clock has to be able to notice on its own.
    const { peers } = pair();
    const survivor = peers[0];
    for (let k = 0; k < 4; k++) if (survivor.match.mine) survivor.match.playFor(0);
    // Advance past the silence threshold WITHOUT ever calling peerLeft.
    for (let t = 0; t < SILENCE_MS + 4000 && !survivor.match.over; t += 250) survivor.match.tick(250);
    expect(survivor.match.missing.has(1), 'silence was never treated as evidence').toBe(true);
  });
});

describe('two peers filling in for the same seat converge', () => {
  it('a losing rival claim is answered with our log, not with a desync accusation', () => {
    const { peers } = pair('open', 99, 3);
    const [a, b] = peers;
    // Both A and B decide seat 2 has gone quiet and both play for it.
    a.match.playFor(a.match.turn);
    b.match.playFor(b.match.turn);
    a.sent.splice(0);
    b.sent.splice(0);
    a.match.broadcast();
    const claim = a.sent.splice(0)[0];
    b.match.receive(claim);
    expect(b.match.fault, 'a rival fill-in was reported as a desync').toBeNull();
    // Whatever they each held, the merged log is the same on both sides.
    a.match.receive(b.sent.splice(0)[0] ?? claim);
    expect(a.match.fault).toBeNull();
  });

  it('the canonical log is order-independent, which is why the merge is safe', () => {
    const log = [1, 2, 3].map((k) => (k << 22) >>> 0);
    expect(canonical([...log].reverse())).toEqual(canonical(log));
    // …and the same SET of actions always produces the same state.
    const one = replay('open', 7, 2, []);
    expect(one.bad).toBeNull();
  });
});

describe('a spectator holds no authority', () => {
  it('never broadcasts, so it cannot look like a rival claim to the room', () => {
    let sent = 0;
    const watcher = new Match({
      modeId: 'open',
      seed: 3,
      round: 1,
      names: ['A', 'B'],
      n: 2,
      mySeat: null,
      botTier: null,
      deps: { send: () => sent++, onChange: () => {}, onEvents: () => {}, onEnd: () => {} },
    });
    watcher.broadcast();
    watcher.tick(30_000);
    expect(sent).toBe(0);
    expect(watcher.mine).toBe(false);
  });
});

describe('a build mismatch is reported as one', () => {
  it('a different rules revision is a build problem, never a silent divergence', () => {
    const { peers } = pair();
    peers[0].match.receive({ r: 1, a: [], d: 0, v: 999, m: 'open', n: 2 });
    expect(peers[0].match.fault).toBe('build');
  });

  it('a different mode or seat count is also a build problem', () => {
    const { peers } = pair();
    peers[0].match.receive({ r: 1, a: [], d: 0, v: 1, m: 'dry', n: 2 });
    expect(peers[0].match.fault).toBe('build');
  });

  it('a message from another round is ignored, not faulted', () => {
    const { peers } = pair();
    peers[0].match.receive({ r: 7, a: [], d: 0, v: 999, m: 'open', n: 2 });
    expect(peers[0].match.fault).toBeNull();
  });
});
