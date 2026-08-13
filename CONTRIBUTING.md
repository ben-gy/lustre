# Contributing to Lustre

Thanks for your interest in improving Lustre.

## Copyright assignment (required)

By submitting a contribution (a pull request, patch, or any other change) you
**assign the copyright in that contribution to Ben Richardson**, and you confirm
you have the right to do so. This keeps the copyright in the project held by a
single party, so the project can continue to be offered under both the
[GNU AGPL-3.0-or-later](./LICENSE) and a separate commercial licence (see
[ADDITIONAL-TERMS.md](./ADDITIONAL-TERMS.md)).

If you cannot assign copyright, please open an issue to discuss before sending a
pull request.

## Ground rules

- Keep the game **self-contained**: no CDN assets, no third-party fonts, no
  trackers beyond the existing Cloudflare Web Analytics beacon and the hosted
  feedback widget. Art and audio stay procedural.
- The shared engine (`@ben-gy/game-engine`) is a **dependency** — never vendor or
  edit it from here.
- Run `npm test` and `npm run build` before opening a pull request; both must pass.
- New gameplay needs tests. The balance, mechanism, contrast and layout invariants
  are load-bearing — do not weaken an assertion to get to green. In particular:
  the depletion constants and the bot's evaluation weights are numbers the
  simulation chose, and changing either means re-running the sweep, not editing
  the expectation.

## SPDX headers

Every source file under `src/` carries a three-line SPDX header. Keep it.
