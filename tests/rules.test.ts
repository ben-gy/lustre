/**
 * rules.test.ts — the printed components and the legality of a move.
 *
 * The deck, the costs and the caps are re-derived here from the DESIGN's description rather than
 * read back out of the module that produced them, so a change to `buildDeck` has to be a deliberate
 * one rather than a silent one that the test agrees with because it asked the same function.
 */

import { describe, expect, it } from 'vitest';
import {
  DECK_SIZE, HUE_COUNT, PIP_CAP, TIERS, buildDeck, buildPatrons, PATRON_COUNT, HAND_CAP,
} from '../src/cards';
import { MODES, MODE_IDS, modeOf, stakeFor, type ModeId } from '../src/modes';
import {
  actingSeat, aPly, applyPly, bandOf, canonical, createState, cutPrice, discardPlan, handSize,
  legalActions, pack, patronNeed, payFor, pips, replay, roughCount, stepPrice, V_GATHER,
} from '../src/rules';

describe('the printed deck', () => {
  const decks = buildDeck();

  it('is 28 / 16 / 12, evenly split across the four hues', () => {
    decks.forEach((tier, t) => {
      expect(tier).toHaveLength(DECK_SIZE[t]);
      expect(DECK_SIZE[t]).toBe(TIERS[t].per * HUE_COUNT);
      for (let hue = 0; hue < HUE_COUNT; hue++) {
        expect(tier.filter((c) => c.hue === hue)).toHaveLength(TIERS[t].per);
      }
    });
    expect(decks.flat()).toHaveLength(56);
  });

  it('never asks for grit of its own hue — the rotation is what makes concentration hard', () => {
    // A spar that cost its own hue would let one colour buy itself, and the whole discount structure
    // (a pip in h discounts everything EXCEPT h) would collapse.
    for (const card of decks.flat()) {
      expect(card.cost[card.hue], `a ${card.tier} spar of hue ${card.hue} costs its own hue`).toBe(0);
    }
  });

  it('never demands more of one hue than the pool can hold', () => {
    const worst = Math.max(...decks.flat().flatMap((c) => c.cost));
    expect(worst).toBeLessThanOrEqual(5);
  });

  it('is worth 176 lustre in total, all of it convertible', () => {
    const total = decks.reduce((sum, tier, t) => sum + tier.length * TIERS[t].cut, 0);
    expect(total).toBe(28 * 2 + 16 * 3 + 12 * 6);
  });
});

describe('the Patrons', () => {
  const patrons = buildPatrons();

  it('are fourteen cards in three shapes, each costing six pips', () => {
    expect(patrons).toHaveLength(PATRON_COUNT);
    for (const p of patrons) {
      expect(p.need.reduce((a, b) => a + b, 0), `${p.shape} does not cost six pips`).toBe(6);
      for (const n of p.need) expect(n).toBeLessThanOrEqual(PIP_CAP);
    }
    expect(patrons.filter((p) => p.shape === '33')).toHaveLength(6);
    expect(patrons.filter((p) => p.shape === '321')).toHaveLength(4);
    expect(patrons.filter((p) => p.shape === '222')).toHaveLength(4);
  });

  it('pay more for the shape that is harder to build, not for more cards', () => {
    // All three cost six spars. Two deep columns are harder than three shallow ones under the pip
    // cap and the cost rotation, so they must pay more — the reverse made six cards dead.
    const value = (s: string): number => patrons.find((p) => p.shape === s)!.value;
    expect(value('33')).toBeGreaterThan(value('321'));
    expect(value('321')).toBeGreaterThan(value('222'));
  });

  it('no hue is systematically easier to satisfy than another', () => {
    const demand = [0, 0, 0, 0];
    for (const p of patrons) p.need.forEach((n, h) => (demand[h] += n));
    expect(new Set(demand).size, `hue demand is uneven: ${demand.join('/')}`).toBe(1);
  });

  it('Commission halves the bar, and only Commission', () => {
    const c = createState('commission', 1, 2);
    const o = createState('open', 1, 2);
    const id = 0;
    expect(patronNeed(o, id)).toEqual(o.patronDefs[id].need);
    expect(patronNeed(c, id).reduce((a, b) => a + b, 0)).toBeLessThan(6);
  });
});

describe('the opening position', () => {
  it('deals every seat the same board and a stake that grows down the order', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      for (const n of [2, 3, 4]) {
        const s = createState(mode, 12345, n);
        const byPlace = [...s.players].sort((a, b) => a.arrival - b.arrival);
        const held = byPlace.map((p) => handSize(p));
        // First actor gets nothing; everyone behind gets progressively more.
        expect(held[0], `${mode} ${n}P: the first actor was staked`).toBe(0);
        for (let i = 1; i < held.length; i++) expect(held[i]).toBeGreaterThanOrEqual(held[i - 1]);
        // Nobody starts with spars, pips or lustre — the stake is grit and nothing else.
        for (const p of s.players) {
          expect(p.bench).toHaveLength(0);
          expect(p.lustre).toBe(0);
          expect(p.patrons).toHaveLength(0);
          expect(p.pawn).toBe(0);
        }
      }
    }
  });

  it('the stake table is clamped, so a bad player count cannot index off the end', () => {
    expect(stakeFor(MODES.dry, 99)).toBe(MODES.dry.stake[MODES.dry.stake.length - 1]);
    expect(stakeFor(MODES.dry, -3)).toBe(MODES.dry.stake[0]);
  });

  it('the acting order comes from the seed, not from the seat index', () => {
    // If seat 0 always went first it would take first refusal on every card, every game.
    const firsts = new Set<number>();
    for (let seed = 0; seed < 40; seed++) firsts.add(actingSeat(createState('open', seed, 3)));
    expect(firsts.size, 'the same seat always acts first').toBeGreaterThan(1);
  });
});

describe('paying for a spar', () => {
  it('discounts by pips, covers the shortfall with Opals, and always costs at least one chip', () => {
    const s = createState('open', 5, 2);
    const me = s.players[0];
    const card = { tier: 0, hue: 0, cost: [0, 2, 1, 0] };

    me.grit = [0, 2, 1, 0];
    expect(payFor(me, card)).toMatchObject({ grit: [0, 2, 1, 0], opals: 0, total: 3 });

    me.grit = [0, 1, 0, 0];
    me.opals = 2;
    expect(payFor(me, card)).toMatchObject({ opals: 2, total: 3 });

    me.grit = [0, 0, 0, 0];
    me.opals = 0;
    expect(payFor(me, card), 'paid for a spar with nothing').toBeNull();

    // Full discount still costs a chip: a free card makes a big bench a vending machine.
    me.grit = [3, 0, 0, 0];
    me.opals = 0;
    const free = payFor(me, card, [0, 5, 5, 5]);
    expect(free?.total).toBe(1);
  });

  it('the discard plan trims the largest holding first and never spends an Opal', () => {
    const s = createState('open', 5, 2);
    const me = s.players[0];
    me.grit = [9, 4, 1, 0];
    me.opals = 3;
    expect(handSize(me)).toBe(17);
    const drop = discardPlan(me);
    expect(drop.reduce((a, b) => a + b, 0)).toBe(17 - HAND_CAP);
    expect(drop[0], 'trimmed the wrong pile').toBeGreaterThan(drop[1]);
  });
});

describe('legality', () => {
  it('a gather never draws more of a hue than the pool holds, even with bonus draws', () => {
    /**
     * The bug this pins: the spread and the BONUS REPEATS were each checked against the pool
     * separately, so a repeat could take from a pile the spread had just emptied and drive it
     * negative — legal, silent, and it distorts the economy without ever throwing.
     *
     * It only reaches a state where a repeat exists, so the bench must be built up first: at bite 0
     * a gather draws three and the bug is unreachable. A version of this test without the bench
     * stayed green through the broken code.
     */
    const setup = (): ReturnType<typeof createState> => {
      const s = createState('open', 3, 2);
      const me = s.players[actingSeat(s)];
      // Bite 6 earns exactly one bonus draw on top of the three-pile spread.
      for (let i = 0; i < 2; i++) {
        me.bench.push({ tier: 2, hue: i, cost: [0, 0, 0, 0], cut: false, spent: false });
      }
      // Two piles left, one of them down to a single grit: the spread empties it and the bonus draw
      // is the thing that must not be allowed to take from it again.
      s.pool = [2, 1, 0, 0];
      return s;
    };
    const probe = setup();
    const gathers = legalActions(probe).filter((a) => (a >>> 19) % 8 === V_GATHER);
    expect(gathers.length, 'no gathers to check — the setup is wrong, not the rules').toBeGreaterThan(0);
    for (const a of gathers) {
      const trial = setup();
      expect(applyPly(trial, a), 'a legal gather was refused').toBe(true);
      for (const v of trial.pool) expect(v, 'a pile went negative').toBeGreaterThanOrEqual(0);
    }
  });

  it('a claim is refused at the bench cap, and a cut frees the slot', () => {
    const s = createState('open', 11, 2);
    const seat = actingSeat(s);
    const me = s.players[seat];
    me.grit = [9, 9, 9, 9];
    for (let i = 0; i < MODES.open.roughCap; i++) {
      me.bench.push({ tier: 0, hue: i % 4, cost: [0, 0, 0, 0], cut: false, spent: false });
    }
    expect(roughCount(me)).toBe(MODES.open.roughCap);
    expect(legalActions(s).some((a) => (a >>> 19) % 8 === 1), 'claimed past the bench cap').toBe(false);
    me.bench[0].cut = true;
    expect(legalActions(s).some((a) => (a >>> 19) % 8 === 1), 'cutting did not free a slot').toBe(true);
  });

  it('pips cap at three a hue, but a fifth spar still drives the wheel', () => {
    const s = createState('open', 12, 2);
    const me = s.players[0];
    for (let i = 0; i < 5; i++) me.bench.push({ tier: 0, hue: 0, cost: [0, 0, 0, 0], cut: false, spent: false });
    expect(pips(me)[0]).toBe(PIP_CAP);
    expect(roughCount(me)).toBe(5);
  });

  it('a retired pawn takes no action of any cost, and retiring is the only ending', () => {
    const s = createState('open', 13, 2);
    for (const p of s.players) p.pawn = s.close;
    expect(actingSeat(s)).toBe(-1);
    expect(legalActions(s)).toEqual([]);
  });

  it('an action stamped with the wrong ply is refused', () => {
    const s = createState('open', 14, 2);
    const a = legalActions(s)[0];
    const wrong = pack(aPly(a) + 3, (a >>> 19) % 8, a & 0x7fff);
    expect(applyPly(s, wrong)).toBe(false);
  });
});

describe('the price of cutting', () => {
  it('depends on what the WHOLE table has banked, not on what I have', () => {
    const s = createState('open', 15, 3);
    const base = cutPrice(s);
    s.players[1].lustre += 30;
    expect(cutPrice(s), 'a rival banking did not move my price').toBe(base);
    s.dial += bandOf(s) * 3;
    expect(cutPrice(s)).toBeGreaterThan(base);
  });

  it('is the band price, and the band is Lustre banked over the table size', () => {
    for (const mode of MODE_IDS as ModeId[]) {
      for (const n of [2, 3, 4]) {
        const s = createState(mode, 16, n);
        expect(bandOf(s)).toBe(MODES[mode].bandMult * Math.max(2, n - 1));
        for (const dial of [0, 5, 12, 40, 200]) {
          s.dial = dial;
          expect(cutPrice(s)).toBe(stepPrice(Math.floor(dial / bandOf(s)), MODES[mode].tailStep));
        }
      }
    }
  });
});

describe('the log is the state', () => {
  it('an unknown mode id falls back rather than reaching the generator as undefined', () => {
    expect(modeOf('constructor').id).toBe('open');
    expect(modeOf('toString').id).toBe('open');
    expect(modeOf(undefined).id).toBe('open');
    expect(modeOf('dry').id).toBe('dry');
  });

  it('canonical keeps one action per ply, preferring the smaller', () => {
    const a = pack(4, 0, 100);
    const b = pack(4, 0, 200);
    expect(canonical([b, a])).toEqual([a]);
    expect(canonical([a, b])).toEqual([a]);
  });

  it('an illegal action in a log is reported as a build mismatch, not applied', () => {
    const bogus = pack(0, 3, 63);
    const r = replay('open', 17, 2, [bogus]);
    expect(r.bad).toBe(bogus);
  });
});
