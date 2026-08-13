/**
 * sim.ts — the measuring instrument.
 *
 * Two jobs, and they are not the same job. The BALANCE metrics ask "is it still a game on move 4"
 * — leader-wins curve, seat fairness, blowouts, length. The MECHANISM audit asks "did the rule
 * actually fire", by re-deriving the answer from independent constants and auditing the event
 * stream at zero tolerance. A broken mechanic just shifts the curve, so the curve cannot tell you
 * the mechanic works; that is the whole reason both exist.
 *
 * The audit deliberately does NOT import `cutPrice` or `stepPrice`. An audit that reuses the game's
 * own arithmetic is a tautology and stays green through any change to it.
 */

import { MODES, type ModeId } from '../../src/modes';
import {
  actingSeat, applyPly, aVerb, createState, standings, V_CLAIM, V_CUT, V_GATHER, V_PAN, V_PATRON,
  V_SHELVE, type PlyEvent, type State,
} from '../../src/rules';
import { choose, tierOf, type Handicap, type TierName } from '../../src/bot';

export interface GameRecord {
  mode: ModeId;
  n: number;
  seed: number;
  winner: number;
  /** Every seat's final total, by seat index. */
  totals: number[];
  margin: number;
  plies: number;
  events: PlyEvent[];
  /** Total score at each checkpoint tick, by seat. */
  checkpoints: Array<{ tick: number; scores: number[] }>;
  /** Ticks at which each seat made its first cut (or -1). */
  firstCut: number[];
  /** Price paid for each seat's k-th cut. */
  cutPrices: number[][];
  verbCounts: Record<number, number>;
  poolNonEmptyPlies: number;
  /** The seat that got to act first — the seeded order, not seat 0. */
  firstActor: number;
  patronsTaken: number;
  /** Shapes actually taken, so a card class that is never worth taking shows up. */
  shapes: string[];
}

export const CHECKPOINTS = [8, 16, 24, 32];

export interface RunOpts {
  mode: ModeId;
  n: number;
  seed: number;
  /** Tier per seat; a single name applies to all. */
  tiers?: TierName | TierName[];
  /** Handicap per seat. */
  handicaps?: Array<Handicap | undefined>;
  /**
   * Keep the full event stream. OFF by default: a four-player game emits ~90 events, and two
   * hundred games across forty sim calls held enough of them to send one balance assertion from two
   * seconds to six minutes on GC alone. Only the mechanism audit needs them.
   */
  keepEvents?: boolean;
}

export function runGame(o: RunOpts): GameRecord {
  const s = createState(o.mode, o.seed, o.n);
  const firstActor = actingSeat(s);
  const tiers: TierName[] =
    Array.isArray(o.tiers) ? o.tiers : new Array(o.n).fill(o.tiers ?? 'cutter');
  const events: PlyEvent[] = [];
  const checkpoints: Array<{ tick: number; scores: number[] }> = [];
  const firstCut = new Array<number>(o.n).fill(-1);
  const cutPrices: number[][] = Array.from({ length: o.n }, () => []);
  const verbCounts: Record<number, number> = {};
  let poolNonEmptyPlies = 0;
  let nextCheckpoint = 0;
  let guard = 0;

  while (!s.over && guard++ < 500) {
    const seat = actingSeat(s);
    if (seat < 0) break;

    // Checkpoints are read off the WHEEL, not the ply count, because seats do not act equally often.
    const minPawn = Math.min(...s.players.map((p) => p.pawn));
    while (nextCheckpoint < CHECKPOINTS.length && minPawn >= CHECKPOINTS[nextCheckpoint]) {
      checkpoints.push({
        tick: CHECKPOINTS[nextCheckpoint],
        scores: s.players.map((p, i) => p.lustre + patronValue(s, i)),
      });
      nextCheckpoint++;
    }
    if (s.pool.some((v) => v > 0)) poolNonEmptyPlies++;

    const a = choose(s, seat, tierOf(tiers[seat]), o.seed, o.handicaps?.[seat] ?? {});
    if (a < 0) break;
    const before = s.players[seat].pawn;
    const dialBefore = s.dial;
    if (!applyPly(s, a, events)) throw new Error(`illegal ply in ${o.mode} seed ${o.seed}`);
    const verb = aVerb(a);
    verbCounts[verb] = (verbCounts[verb] ?? 0) + 1;
    if (verb === V_CUT || (verb === V_PATRON && MODES[o.mode].patronIsVerb)) {
      const price = s.players[seat].pawn - before;
      cutPrices[seat].push(price);
      if (firstCut[seat] < 0) firstCut[seat] = before;
      void dialBefore;
    }
  }
  while (checkpoints.length < CHECKPOINTS.length) {
    checkpoints.push({
      tick: CHECKPOINTS[checkpoints.length],
      scores: s.players.map((p, i) => p.lustre + patronValue(s, i)),
    });
  }

  const table = standings(s);
  const totals = new Array<number>(o.n).fill(0);
  for (const row of table) totals[row.seat] = row.total;
  return {
    mode: o.mode,
    n: o.n,
    seed: o.seed,
    winner: table[0].seat,
    totals,
    margin: table[0].total - (table[1]?.total ?? 0),
    plies: s.ply,
    events: o.keepEvents ? events : [],
    checkpoints,
    firstCut,
    cutPrices,
    verbCounts,
    poolNonEmptyPlies,
    firstActor,
    patronsTaken: s.players.reduce((a, p) => a + p.patrons.length, 0),
    shapes: s.players.flatMap((p) => p.patrons.map((id) => s.patronDefs[id].shape)),
  };
}

/**
 * The advantage of acting first, which is a different question from seat fairness now that the
 * order is dealt off the seed. Seat fairness can be perfect while the first actor still wins two
 * games in three, and that is the number a player would actually feel.
 */
export function firstActorEdge(games: GameRecord[]): { first: number; rest: number; winRate: number } {
  let first = 0;
  let rest = 0;
  let restCount = 0;
  let wins = 0;
  for (const g of games) {
    first += g.totals[g.firstActor];
    if (g.winner === g.firstActor) wins++;
    for (let seat = 0; seat < g.n; seat++) {
      if (seat === g.firstActor) continue;
      rest += g.totals[seat];
      restCount++;
    }
  }
  return { first: first / games.length, rest: rest / restCount, winRate: wins / games.length };
}

const patronValue = (s: State, seat: number): number => {
  let v = 0;
  for (const id of s.players[seat].patrons) v += s.patronDefs[id].value;
  return v;
};

/** Independent seed families. One family agreeing with itself is not replication. */
export function seedFamily(family: number, count: number): number[] {
  const out: number[] = [];
  const bases = [0x1234567, 0x9e3779b9, 0x51ed270b];
  let h = bases[family % bases.length] >>> 0;
  for (let i = 0; i < count; i++) {
    h = (Math.imul(h ^ (h >>> 15), 0x2545f491) + 0x6d2b79f5) >>> 0;
    out.push(h);
  }
  return out;
}

export function runMany(mode: ModeId, n: number, seeds: number[], o: Partial<RunOpts> = {}): GameRecord[] {
  return seeds.map((seed) => runGame({ mode, n, seed, ...o }));
}

// ── balance metrics ─────────────────────────────────────────────────────────────────────────────

/**
 * P(the seat leading at this checkpoint eventually wins). Flat and near chance early, spiking only
 * at the end, is what "still a game on move 4" looks like as a number.
 *
 * Ties at the checkpoint are DROPPED, not counted as a lead for the lowest seat. Counting a tied
 * position as a lead is exactly the kind of plausible-looking measurement that has lied to this
 * factory before.
 */
export function leaderCurve(games: GameRecord[]): Array<{ tick: number; p: number; samples: number }> {
  return CHECKPOINTS.map((tick, idx) => {
    let hits = 0;
    let samples = 0;
    for (const g of games) {
      const scores = g.checkpoints[idx]?.scores ?? [];
      const best = Math.max(...scores);
      const leaders = scores.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
      if (leaders.length !== 1) continue;
      samples++;
      if (leaders[0] === g.winner) hits++;
    }
    return { tick, p: samples === 0 ? NaN : hits / samples, samples };
  });
}

/**
 * The fraction of seats with a non-zero score at each checkpoint.
 *
 * This is a GATE IN FRONT of the leader curve, not a metric beside it. If almost nobody has scored
 * yet, "who is leading" is measuring noise, and a leader curve that reads 50% there is a vacuous
 * pass rather than a healthy game.
 */
export function scoringFraction(games: GameRecord[]): number[] {
  return CHECKPOINTS.map((_, idx) => {
    let scored = 0;
    let total = 0;
    for (const g of games) {
      for (const v of g.checkpoints[idx]?.scores ?? []) {
        total++;
        if (v > 0) scored++;
      }
    }
    return total === 0 ? 0 : scored / total;
  });
}

/**
 * Mean final score per seat.
 *
 * Mean SCORE, not win rate: the same build measured wildly different win-rate spreads under
 * different seed schemes while mean score saw the identical bias with a standard error under a
 * point. Win rate is reported alongside because mean score is blind to a tiebreak-only bias.
 */
export function seatMeans(games: GameRecord[]): { means: number[]; se: number[]; winRate: number[] } {
  const n = games[0]?.n ?? 0;
  const sums = new Array<number>(n).fill(0);
  const sqs = new Array<number>(n).fill(0);
  const wins = new Array<number>(n).fill(0);
  for (const g of games) {
    for (let seat = 0; seat < n; seat++) {
      sums[seat] += g.totals[seat];
      sqs[seat] += g.totals[seat] ** 2;
    }
    wins[g.winner]++;
  }
  const m = games.length;
  return {
    means: sums.map((v) => v / m),
    se: sums.map((v, i) => {
      const mean = v / m;
      const varr = Math.max(0, sqs[i] / m - mean * mean);
      return Math.sqrt(varr / m);
    }),
    winRate: wins.map((w) => w / m),
  };
}

export const blowoutRate = (games: GameRecord[], threshold: number): number =>
  games.filter((g) => g.margin >= threshold).length / games.length;

export const meanOf = (xs: number[]): number => (xs.length === 0 ? NaN : xs.reduce((a, b) => a + b, 0) / xs.length);

export function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return NaN;
  const sorted = xs.slice().sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Spread of the price each seat paid for its k-th conversion.
 *
 * THE DESIGN'S CENTRAL CLAIM lives here. The dial is meant to be a rivalrous commons: what you pay
 * depends on what everybody has banked, not only on what you have. If a perfect round-robin were to
 * hand every seat the identical price schedule, this variance would be ~0 and the "shared" dial
 * would be a personal escalator wearing a hat. That is the cheapest thing to check and the most
 * expensive thing to be wrong about.
 */
export function kthCutPriceVariance(games: GameRecord[], k: number): { variance: number; samples: number } {
  const prices: number[] = [];
  for (const g of games) {
    const seen: number[] = [];
    for (const seat of g.cutPrices) if (seat.length > k) seen.push(seat[k]);
    if (seen.length >= 2) prices.push(...seen.map((p) => p - meanOf(seen)));
  }
  if (prices.length < 2) return { variance: 0, samples: prices.length };
  const m = meanOf(prices);
  return { variance: meanOf(prices.map((p) => (p - m) ** 2)), samples: prices.length };
}

// ── the mechanism audit ─────────────────────────────────────────────────────────────────────────

/**
 * Re-derived from the DESIGN's constants, deliberately not imported from the game.
 *
 * "Three Lustre per band per rival, two ticks at the bottom, rising by one a band to a band of six
 * and then by the mode's tail" is the rule as written in the plan. If the shipped `stepPrice` ever
 * drifts from it, this goes red — which is the entire point of writing it out twice on purpose.
 */
function auditPrice(dial: number, players: number, mode: ModeId): number {
  // The multiplier is the one tuned number and is read from the mode; every other step of the
  // derivation is written out again on purpose, so a drift in `stepPrice` or `bandValue` turns this
  // red instead of agreeing with itself.
  const bandValue = MODES[mode].bandMult * Math.max(2, players - 1);
  const band = Math.floor(dial / bandValue);
  const tail = mode === 'dry' ? 3 : 2;
  return band <= 6 ? band + 2 : 8 + tail * (band - 6);
}

export interface MechanismReport {
  /** Cuts charged a price that is not the band price for the dial they were charged against. */
  mispriced: number;
  /** Cuts whose banked value did not move the dial by exactly that value. */
  dialDrift: number;
  /** Actions that took a pawn past the Close. */
  overshoot: number;
  /** Conversions in total, so a zero-violation count on zero events cannot pass silently. */
  conversions: number;
  /** How often the price actually rose during a game — the brake engaging at all. */
  priceRises: number;
}

/**
 * Audit every conversion in the event stream from OUTSIDE the rules.
 *
 * A rule-violation COUNT, not a duration or an average: a duration metric has no zero-tolerance
 * bound because late in a game a high price is honest, and a "the price felt high" threshold is a
 * number to tune rather than a rule to enforce.
 */
export function auditMechanism(games: GameRecord[]): MechanismReport {
  const r: MechanismReport = { mispriced: 0, dialDrift: 0, overshoot: 0, conversions: 0, priceRises: 0 };
  for (const g of games) {
    let dial = 0;
    let lastPrice = -1;
    for (const e of g.events) {
      if (e.tick + e.cost > MODES[g.mode].close) r.overshoot++;
      const isConversion = e.kind === 'cut' || (e.kind === 'patron' && MODES[g.mode].patronIsVerb);
      if (!isConversion) continue;
      r.conversions++;
      if (e.dialBefore !== dial) r.dialDrift++;
      const expected = auditPrice(dial, g.n, g.mode);
      if (e.cost !== expected) r.mispriced++;
      if (lastPrice >= 0 && expected > lastPrice) r.priceRises++;
      lastPrice = expected;
      dial += e.value;
    }
  }
  return r;
}

export const VERB_LABEL: Record<number, string> = {
  [V_GATHER]: 'gather',
  [V_CLAIM]: 'claim',
  [V_SHELVE]: 'shelve',
  [V_CUT]: 'cut',
  [V_PAN]: 'pan',
  [V_PATRON]: 'patron',
};
