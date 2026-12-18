// Headless verification for The Lantern Bid. Runs the exact engine and AI
// the browser ships: zone invariants, legality fuzzing, seed replay,
// shuffle sanity, a 1,200-game balance simulation, a personality
// simulation with the real Monte Carlo rivals, and a paired
// Monte-Carlo-vs-heuristic comparison. Exits non-zero on any failure.
// Usage: node tools/verify.mjs [--quick]   (--quick quarters the simulations)
import {
  cardSuit, forbiddenBid, gameHash, legalBids, legalCards, newGame,
  nextRound, placeBid, playCard, standings, zoneCheck,
} from '../game/src/engine.js';
import {
  chooseBid, chooseCard, heuristicBid, heuristicCard, makeRng,
} from '../game/src/ai.js';

const SCALE = process.argv.includes('--quick') ? 0.25 : 1;
let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures++;
}

// Play one full game. policy(player) returns {bid(state,p), card(state,p)}.
function playGame(seed, policy, onAction = null) {
  const state = newGame(seed);
  while (state.phase !== 'gameOver') {
    while (state.phase === 'bid') {
      const p = state.turn;
      placeBid(state, p, policy(p).bid(state, p));
      onAction?.(state);
    }
    while (state.phase === 'play') {
      const p = state.turn;
      playCard(state, p, policy(p).card(state, p));
      onAction?.(state);
    }
    if (state.phase === 'roundEnd') nextRound(state);
  }
  return state;
}

const heuristicPolicy = () => ({
  bid: (s, p) => heuristicBid(s, p),
  card: (s, p) => heuristicCard(s, p),
});

// 1. Zone invariant over 10,000 random legal bot actions.
{
  const rng = makeRng(424242);
  let actions = 0;
  let zoneFailures = 0;
  let seed = 7000;
  while (actions < 10000) {
    const state = newGame(seed++);
    while (state.phase !== 'gameOver' && actions < 10000) {
      while (state.phase === 'bid' && actions < 10000) {
        const legal = legalBids(state, state.turn);
        placeBid(state, state.turn, legal[Math.floor(rng() * legal.length)]);
        actions++;
        if (!zoneCheck(state).ok) zoneFailures++;
      }
      while (state.phase === 'play' && actions < 10000) {
        const legal = legalCards(state, state.turn);
        playCard(state, state.turn, legal[Math.floor(rng() * legal.length)]);
        actions++;
        if (!zoneCheck(state).ok) zoneFailures++;
      }
      if (state.phase === 'roundEnd') nextRound(state);
    }
  }
  check('zone invariant', zoneFailures === 0, `${actions} random legal actions, ${zoneFailures} violations`);
}

// 2. Legality fuzz: follow-suit, hook rule, and AI choices always legal.
{
  const rng = makeRng(1357);
  let followViolations = 0;
  let hookViolations = 0;
  let aiIllegal = 0;
  let decisions = 0;
  for (let g = 0; g < 300; g++) {
    const state = newGame(31000 + g);
    while (state.phase !== 'gameOver') {
      while (state.phase === 'bid') {
        const p = state.turn;
        const hook = forbiddenBid(state, p);
        if (hook !== null && legalBids(state, p).includes(hook)) hookViolations++;
        const bid = g % 3 === 0
          ? chooseBid(state, p, rng, { samples: 14, timeMs: 1e9 })
          : heuristicBid(state, p);
        if (!legalBids(state, p).includes(bid)) aiIllegal++;
        decisions++;
        placeBid(state, p, bid);
      }
      while (state.phase === 'play') {
        const p = state.turn;
        const legal = legalCards(state, p);
        if (state.trick.length > 0) {
          const led = cardSuit(state.trick[0].card);
          const hasLed = state.hands[p].some((c) => cardSuit(c) === led);
          if (hasLed && legal.some((c) => cardSuit(c) !== led)) followViolations++;
        }
        const card = g % 3 === 0
          ? chooseCard(state, p, rng, { samples: 14, timeMs: 1e9 })
          : heuristicCard(state, p);
        if (!legal.includes(card)) aiIllegal++;
        decisions++;
        playCard(state, p, card);
      }
      if (state.phase === 'roundEnd') nextRound(state);
    }
  }
  check('follow-suit legality', followViolations === 0, `${followViolations} violations`);
  check('hook rule', hookViolations === 0, `${hookViolations} forbidden bids offered`);
  check('AI choices legal', aiIllegal === 0, `${decisions} decisions, ${aiIllegal} illegal`);
}

// 3. Seed replay: same seed + same policy = identical game hash.
{
  const a = playGame(20261218, heuristicPolicy);
  const b = playGame(20261218, heuristicPolicy);
  const c = playGame(20261219, heuristicPolicy);
  check('seed replay hash', gameHash(a) === gameHash(b) && gameHash(a) !== gameHash(c),
    `hash ${gameHash(a)} reproduced, neighbour seed differs`);
  const historySum = [0, 1, 2, 3].map((p) => a.history.reduce((sum, h) => sum + h.delta[p], 0));
  check('standings match history', historySum.every((v, p) => v === a.scores[p]),
    `scores ${a.scores.join('/')}`);
}

// 4. Shuffle sanity: Lantern suit distribution over 4,000 deals.
{
  const counts = [0, 0, 0, 0];
  for (let i = 0; i < 4000; i++) counts[newGame(90000 + i).trump]++;
  const expected = 1000;
  const chi2 = counts.reduce((sum, n) => sum + ((n - expected) ** 2) / expected, 0);
  check('shuffle uniformity (Lantern suit)', chi2 < 16.27,
    `counts ${counts.join('/')}, chi2=${chi2.toFixed(2)} (df=3, p=0.001 bound 16.27)`);
}

// 5. Balance: 1,200 heuristic bot-vs-bot games.
{
  const games = Math.round(1200 * SCALE);
  let exact = 0;
  let rounds = 0;
  let nilBids = 0;
  let nilMade = 0;
  let lanternBonuses = 0;
  const scoreTotals = [0, 0, 0, 0];
  const wins = [0, 0, 0, 0];
  const allScores = [];
  for (let g = 0; g < games; g++) {
    const state = playGame(500000 + g, heuristicPolicy);
    wins[standings(state)[0].player]++;
    for (const h of state.history) {
      for (let p = 0; p < 4; p++) {
        rounds++;
        if (h.taken[p] === h.bids[p]) exact++;
        if (h.bids[p] === 0) { nilBids++; if (h.taken[p] === 0) nilMade++; }
        lanternBonuses += h.bonus[p] / 3;
      }
    }
    for (let p = 0; p < 4; p++) { scoreTotals[p] += state.scores[p]; allScores.push(state.scores[p]); }
  }
  allScores.sort((x, y) => x - y);
  const median = allScores[Math.floor(allScores.length / 2)];
  const p90 = allScores[Math.floor(allScores.length * 0.9)];
  check('balance simulation', exact / rounds > 0.30 && exact / rounds < 0.60,
    `${games} games, exact-bid rate ${(100 * exact / rounds).toFixed(1)}%, ` +
    `nil made ${nilMade}/${nilBids} (${(100 * nilMade / Math.max(1, nilBids)).toFixed(1)}%), ` +
    `Lantern catches/round ${(lanternBonuses / (games * 10)).toFixed(2)}, ` +
    `median score ${median}, p90 ${p90}, wins by seat ${wins.join('/')}, ` +
    `avg score by seat ${scoreTotals.map((v) => (v / games).toFixed(1)).join('/')}`);
}

// 6. Personalities with real Monte Carlo (light sampling for speed) vs a
// heuristic human seat: exact rate and average score per rival.
{
  const games = Math.round(240 * SCALE);
  const exact = [0, 0, 0, 0];
  const rounds = [0, 0, 0, 0];
  const scoreTotals = [0, 0, 0, 0];
  const wins = [0, 0, 0, 0];
  for (let g = 0; g < games; g++) {
    const rng = makeRng(777000 + g);
    const policy = (p) => p === 0 ? heuristicPolicy() : {
      bid: (s, pl) => chooseBid(s, pl, rng, { samples: 18, timeMs: 1e9 }),
      card: (s, pl) => chooseCard(s, pl, rng, { samples: 18, timeMs: 1e9 }),
    };
    const state = playGame(600000 + g, policy);
    wins[standings(state)[0].player]++;
    for (const h of state.history) {
      for (let p = 0; p < 4; p++) {
        rounds[p]++;
        if (h.taken[p] === h.bids[p]) exact[p]++;
      }
    }
    for (let p = 0; p < 4; p++) scoreTotals[p] += state.scores[p];
  }
  const names = ['heuristic seat', 'Mira (gambler)', 'Cas (calculator)', 'Vex (spoiler)'];
  for (let p = 0; p < 4; p++) {
    console.log(`      ${names[p]}: exact ${(100 * exact[p] / rounds[p]).toFixed(1)}%, ` +
      `avg score ${(scoreTotals[p] / games).toFixed(1)}, wins ${wins[p]}/${games}`);
  }
  check('Monte Carlo rivals beat heuristic seat',
    (scoreTotals[1] + scoreTotals[2] + scoreTotals[3]) / 3 > scoreTotals[0],
    `avg rival ${((scoreTotals[1] + scoreTotals[2] + scoreTotals[3]) / 3 / games).toFixed(1)} vs heuristic ${(scoreTotals[0] / games).toFixed(1)}`);
}

// 7. Paired delta: calculator seat with Monte Carlo vs the same seat
// heuristic, identical seeds and opponents.
{
  const games = Math.round(160 * SCALE);
  let mcScore = 0;
  let heurScore = 0;
  let mcExact = 0;
  let heurExact = 0;
  let rounds = 0;
  for (let g = 0; g < games; g++) {
    const seed = 800000 + g;
    const rng = makeRng(555000 + g);
    const mc = playGame(seed, (p) => p === 2 ? {
      bid: (s, pl) => chooseBid(s, pl, rng, { samples: 26, timeMs: 1e9 }),
      card: (s, pl) => chooseCard(s, pl, rng, { samples: 26, timeMs: 1e9 }),
    } : heuristicPolicy());
    const heur = playGame(seed, heuristicPolicy);
    mcScore += mc.scores[2];
    heurScore += heur.scores[2];
    for (const h of mc.history) { rounds++; if (h.taken[2] === h.bids[2]) mcExact++; }
    for (const h of heur.history) if (h.taken[2] === h.bids[2]) heurExact++;
  }
  check('Monte Carlo beats heuristic (paired)',
    mcScore > heurScore,
    `${games} paired games, Cas seat avg ${(mcScore / games).toFixed(1)} (MC) vs ${(heurScore / games).toFixed(1)} (heuristic), ` +
    `exact ${(100 * mcExact / rounds).toFixed(1)}% vs ${(100 * heurExact / rounds).toFixed(1)}%`);
}

// 8. AI move timing at full in-game sampling.
{
  const rng = makeRng(99);
  let worst = 0;
  let total = 0;
  let moves = 0;
  for (let g = 0; g < 6; g++) {
    const state = newGame(20261218 + g);
    while (state.phase === 'bid') {
      const p = state.turn;
      const t0 = Date.now();
      const bid = p === 0 ? heuristicBid(state, p) : chooseBid(state, p, rng);
      if (p > 0) { worst = Math.max(worst, Date.now() - t0); total += Date.now() - t0; moves++; }
      placeBid(state, p, bid);
    }
    while (state.phase === 'play') {
      const p = state.turn;
      const t0 = Date.now();
      const card = p === 0 ? heuristicCard(state, p) : chooseCard(state, p, rng);
      if (p > 0) { worst = Math.max(worst, Date.now() - t0); total += Date.now() - t0; moves++; }
      playCard(state, p, card);
    }
  }
  check('AI move under 300ms', worst < 300,
    `${moves} full-strength decisions, worst ${worst}ms, avg ${(total / moves).toFixed(1)}ms`);
}

console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
