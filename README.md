# Lustre

**Your engine is your score. Spend it, or watch the price of spending it rise.**

🎮 Play: https://lustre.benrichardson.dev

## What it is

Lustre is an engine-builder built on one idea: **a rough spar on your bench is either your engine or
your score, and never both.** While it is rough it discounts everything you buy and drives your
wheel so you gather more each turn. Cut it and it pays its number in lustre — and then it is
finished. No more discount, no more bite. Your bench only holds six, so something always has to go.

The twist is what conversion costs. There are no turns: everyone shares one **wheel**, and whoever
is furthest back acts, so a cheap move buys you another go sooner. Cutting costs **ticks on that
wheel**, at a price read off a public **dial** — and the dial is pushed by every point *anybody* at
the table banks. Convert early and it is cheap. Hoard, and your rivals raise the price on you while
you wait. The number in the circle on a card is both what it scores and how far it pushes the dial,
so the whole decision is one number in one place.

Solo you play two bots immediately — no lobby, no waiting. With friends it is 2–4 players in a
peer-to-peer room. It is turn-based and low-state, so it plays fine over a phone connection.

## How to play

Tap something to **arm** it, then tap the big bar at the bottom to commit. The bar always states the
exact consequence — `CUT Deep ▲ · 4t → +6 ✦ · dial +6` — so the price, the reward and what it does to
everyone else are in the place you are already looking.

- **Gather** grit from the pool (2 ticks). A bigger bite takes more each time.
- **Claim** a spar from the Lode (2 ticks). A spar's cost is discounted by your pips in the *other*
  hues — piling into one colour is deliberately awkward.
- **Shelve** a spar to keep it from a rival (2 ticks), taking an Opal if it came from the deeper rows.
- **Cut** a rough spar to bank it (the dial's price in ticks).
- **Patrons** pay for pips — but cutting destroys pips, so take the order *before* you start
  converting.

On a keyboard: 1–4 take grit, Enter commits, Escape clears.

## Modes

| Mode | What changes |
|---|---|
| **Open Wheel** | The reference game. 48 ticks. |
| **Dry Lode** | The first grit of every payment is destroyed instead of returning to the pool, and a fifth verb — **Pan** — recovers from the spoil heap at a flat rate, so your engine buys you nothing there. |
| **Commission** | There is no Cut verb at all. Ten contested orders are the only score, and filling one costs ticks *and* burns two of your rough spars. |

## Multiplayer

Live peer-to-peer for 2–4 players, over WebRTC. Create a room and share the link, scan the QR, or
type the code.

**There is no host.** Lustre hides nothing — both decks come off one shared seed and every card on
the table is face up — so the whole state is a pure replay of the move list, and every browser
computes it independently. Each peer sends the *entire* move log in every message (a finished round
is a couple of hundred small integers), which means a dropped datagram is unobservable, a peer that
joins mid-round is instantly in sync, and somebody closing their laptop cannot pause the game: the
remaining players fill in for the empty seat with the same deterministic bot, and the round finishes.

A public relay is used only to introduce browsers to each other. No game state ever touches a server,
and there is no server to touch. Connecting does reveal your IP address to the people in your room,
which is how peer-to-peer works everywhere — that is disclosed in the About panel.

## Balance

Every constant that shapes the game was chosen by simulation, not by argument, and the numbers are
pinned in `tests/balance.test.ts` so they cannot drift:

- **The bench cap** is what makes conversion a decision. With a slack bench the only thing forcing a
  cut is the clock, and every seat shares one clock — so every bot converted within a couple of ticks
  of every other and almost nobody had scored anything by three-quarters distance.
- **The starting order is dealt from the seed**, not by seat index. Every verb but Cut costs two
  ticks, so pawns stay level and the tie-break was resolving the same way all game: seat 0 took first
  refusal on every card and won 62% of two-player games.
- **The stake** pays off the remaining first-actor advantage in grit, scaled by player count. Dry
  Lode needed the most of it — destroying grit makes the pool poorer for everyone behind you.

Verified across three independent seed families at n=200 per configuration.

## Tech

- Vite 6 + vanilla TypeScript
- DOM rendering (crisp text, real hit targets, accessible by default)
- Shared engine: P2P netcode, multi-round sessions, lobby + join QR, deterministic RNG, procedural audio
- Vitest for the rules, the P2P-sync invariant, balance, mechanism, contrast and layout
- GitHub Pages hosting

No cookies, no fingerprinting, no third-party fonts. Anonymous, cookie-less page-view counts via
Cloudflare Web Analytics.

## Local dev

```bash
npm install
npm run dev
npm test
npm run build
npm run preview
```

## License

[GNU Affero General Public License v3.0 or later](./LICENSE), with an attribution
requirement added under section 7(b) — see [ADDITIONAL-TERMS.md](./ADDITIONAL-TERMS.md).

A separate commercial licence without the AGPL's source-disclosure obligations is
available on request: <hi@ben.gy>.

Third-party components keep their own licences — see [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).
