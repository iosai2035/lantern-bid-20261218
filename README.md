[![make.fun · best-card-game-20261218-0000](https://make.fun/badge/best-card-game-20261218-0000.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![rank](https://make.fun/badge/best-card-game-20261218-0000/iosai2035/lantern-bid-20261218/rank.svg)](https://make.fun/bounty/best-card-game-20261218-0000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)
[![reward](https://make.fun/badge/best-card-game-20261218-0000/iosai2035/lantern-bid-20261218/reward.svg)](https://make.fun/bounty/best-card-game-20261218-0000?utm_source=github&utm_medium=readme&utm_campaign=best-card-game-20261218-0000)

# 🏮 The Lantern Bid

**Bid exactly — one trick too many busts you. The Lantern names trump; catch its rank for +3.**

Exact-bid trick-taking against three honest AI rivals, in a lantern-lit
tavern. Ten rounds of 8, 7, 6, 5, 4, 3, 2, 1, 4, then 8 tricks. Every round
one face-up **Lantern card** names the trump suit — and whoever takes a trick
containing a card of the Lantern's rank (gold dot) pockets a **+3 bonus**,
whether they make their bid or bust. The dealer bids last and is **hooked**:
their bid may not make the bids total the tricks available, so somebody
fails every single round.

## Play it

```sh
node serve.ts            # then open http://localhost:8080
node tools/verify.mjs    # headless engine/AI verification (~70s)
```

Any static file server over `game/` works too; there is no build step.

## How it plays

- Bid exactly how many tricks you will take. Exact scores `10 + bid`, an
  exact nil scores 15, a miss scores `−|bid − taken|` (plus Lantern bonuses).
- Follow the led suit if you can; otherwise trump or discard. Highest trump,
  else highest of the led suit, takes the trick and leads the next.
- Bid pips under every seat read at a glance: filled = tricks taken,
  ring = the bid, red = bust. Legal cards rise and light; illegal cards dim.
- Mouse, touch, or keyboard (← → + Enter, number keys 1–8, arrows to bid).
  Synthesised Web Audio sound (card flicks, Lantern bell, exact/bust stings),
  reduced-motion respected, `?seed=` replays any game deterministically.

## The rivals — honest AI, provably

No rival ever sees a hidden hand. Each decision uses only their own cards,
the Lantern, the bids, played cards, and voids inferred when someone fails
to follow suit:

- **Mira, the gambler** — bids a trick heavy, chases the nil, loves the
  Lantern bonus.
- **Cas, the calculator** — pure determinized Monte Carlo: samples the
  unseen cards into the other hands consistent with inferred voids, plays
  each sampled deal out with a heuristic policy, and picks the card (or
  bid) with the best exact-bid outcome. Bidding maximises exact-hit
  probability over the simulated trick distribution, not expected tricks.
- **Vex, the spoiler** — same Monte Carlo, but the utility also rewards
  busting whoever currently leads the table.

## Verification (`node tools/verify.mjs`, ~70s; `--quick` for a quarter run)

The verifier drives the exact engine and AI the browser ships:

| Check | Result |
| --- | --- |
| Zone invariant (every card in exactly one zone) | 10,000 random legal actions, 0 violations |
| Legality fuzz (follow-suit, hook, AI choices) | 69,600 decisions, 0 illegal |
| Seed replay | identical game hash reproduced; neighbour seed differs |
| Shuffle uniformity (Lantern suit, 4,000 deals) | χ² = 0.06 (df = 3) |
| Balance, 1,200 heuristic bot-vs-bot games | exact-bid rate 44.9%, nil made 74.8% of nil bids, 1.08 Lantern catches/round, median score 60 |
| Personalities, 240 games vs heuristic seat | Mira exact 61.0% / avg 84.3, Cas 58.8% / 80.9, Vex 58.6% / 81.3 — heuristic seat 47.0% / 62.3, winning only 15/240 |
| Monte Carlo vs heuristic, 160 paired games | Cas seat avg 80.0 vs 55.4, exact 57.6% vs 42.1% |
| AI move time at full sampling | worst 58 ms, avg 9.8 ms (cap 300 ms) |

## Screenshots

Real headless-Chrome renders of the game's own code (`node tools/shots.mjs`),
staged through the real engine via `?shot=cover|bid|trick|end&seed=20261218`:
title screen over the dealt table, the hooked dealer bid, a mid-trick
follow-suit decision, and the victory standings with per-round history.
The loss screen ("X takes the Lantern", your placing, same standings and
history) is reached in real play and stageable with `?shot=loss`.

## Layout

- `game/index.html` — page shell; `game/src/engine.js` — pure rules engine
  (plain-JSON state, one `legalCards`/`legalBids` source of truth);
  `game/src/ai.js` — heuristic policy + determinized Monte Carlo;
  `game/src/render.js` — canvas renderer (1280×896 logical);
  `game/src/main.js` — controller, input, AI scheduling, shot staging;
  `game/src/audio.js` — synthesised SFX, no assets.
- `main.ts` — hand-in program: copies `game/` + `screenshots/` to `/output`
  (`MAKEFUN_OUTPUT_DIR` locally) and writes `dossier.json`.
- `serve.ts` — local static server. `tools/verify.mjs`, `tools/shots.mjs`.
- No dependencies, no build step, no network requests; original names, art
  and sounds throughout. Genre rules (exact-bid trick-taking, the hook) are
  traditional; the Lantern twist, rivals and presentation are this game's.

MIT licensed — see `LICENSE`.
