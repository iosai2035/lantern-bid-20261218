// Honest AI for The Lantern Bid.
//
// No seat ever looks at a hidden hand. Decisions use only what that player
// can legitimately know: their own cards, the Lantern, bids, cards already
// played, and voids inferred when someone fails to follow suit.
//
// Two layers, the standard strong approach for imperfect-information
// trick-taking: a fast heuristic policy (duck / win-cheap / shed danger),
// and determinized Monte Carlo on top — sample the unseen cards into the
// other hands consistent with inferred voids, play each sampled deal out
// with the heuristic, and pick the card (or bid) with the best average
// exact-bid outcome. Personalities are parameter tweaks on that utility:
// Mira the gambler bids a trick heavy and chases nil, Cas the calculator
// is pure Monte Carlo, Vex the spoiler also values busting the leader.

import {
  cardRank, cardSuit, clone, currentWinner, forbiddenBid, legalBids,
  legalCards, playCard, placeBid, trickStrength,
} from './engine.js';

export const PERSONALITIES = {
  0: { key: 'human', bidSamples: 0, playSamples: 0 },
  1: { key: 'gambler', bidSamples: 180, playSamples: 120 },
  2: { key: 'calculator', bidSamples: 340, playSamples: 240 },
  3: { key: 'spoiler', bidSamples: 230, playSamples: 170 },
};

export function makeRng(seed) {
  let a = (seed >>> 0) || 0x2545f491;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Expected tricks from a hand alone — the heuristic bidder and the prior
// the Monte Carlo bidder corrects.
export function evaluateHand(hand, trump) {
  const bySuit = [[], [], [], []];
  for (const c of hand) bySuit[cardSuit(c)].push(cardRank(c));
  let expected = 0;
  for (let suit = 0; suit < 4; suit++) {
    const ranks = bySuit[suit];
    for (const rank of ranks) {
      if (suit === trump) expected += 0.30 + ((rank - 2) / 12) * 0.62;
      else if (rank === 14) expected += 0.86;
      else if (rank === 13) expected += ranks.includes(14) ? 0.62 : 0.40;
      else if (rank === 12) expected += ranks.includes(14) && ranks.includes(13) ? 0.45 : 0.16;
      else if (rank === 11) expected += 0.05;
    }
    if (suit !== trump) {
      if (ranks.length >= 4) expected += (ranks.length - 3) * 0.22;
      if (ranks.length === 0 && bySuit[trump].length >= 2) expected += 0.55;
      if (ranks.length === 1 && bySuit[trump].length >= 1) expected += 0.28;
    }
  }
  return Math.min(hand.length, expected);
}

export function heuristicBid(state, player) {
  const expected = evaluateHand(state.hands[player], state.trump);
  const legal = legalBids(state, player);
  let best = legal[0];
  let bestDist = Infinity;
  for (const b of legal) {
    const dist = Math.abs(b - expected);
    if (dist < bestDist) { bestDist = dist; best = b; }
  }
  return best;
}

function cardCost(state, card) {
  const rank = cardRank(card);
  let cost = rank;
  if (cardSuit(card) === state.trump) cost += 9;
  if (rank === 14) cost += 5;
  if (rank === cardRank(state.lantern)) cost += 4; // feeding the Lantern rank gifts +3
  return cost;
}

// The heuristic policy. Exact-bid play is mostly about *not* winning:
// duck while shedding cards that might accidentally win later, win as
// cheaply as possible when a trick is needed, and let a rival who is
// already at their bid keep winning themselves into a bust.
export function heuristicCard(state, player) {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
  const bid = state.bids[player] ?? 0;
  const need = bid - state.taken[player];
  const left = state.hands[player].length;
  const lanternRank = cardRank(state.lantern);
  const leading = state.trick.length === 0;
  const lastToPlay = state.trick.length === 3;
  const winnerNow = leading ? null : currentWinner(state);
  const bestStrength = leading ? -Infinity
    : Math.max(...state.trick.map((p) => trickStrength(state, p.card)));
  const wins = legal.filter((c) => trickStrength(state, c) > bestStrength);
  const loses = legal.filter((c) => trickStrength(state, c) <= bestStrength);
  const cheapest = (cards) => cards.slice().sort((a, b) => cardCost(state, a) - cardCost(state, b))[0];
  const priciest = (cards) => cards.slice().sort((a, b) => cardCost(state, b) - cardCost(state, a))[0];

  if (leading) {
    if (need <= 0) {
      // Lead low and harmless; never lead the Lantern rank into the open.
      const safe = legal.filter((c) => cardSuit(c) !== state.trump && cardRank(c) !== lanternRank);
      return cheapest(safe.length ? safe : legal);
    }
    if (need >= left) {
      // Must win everything: cash the biggest winner first.
      return priciest(legal);
    }
    // Need some but not all: cash a sure winner if we hold one, else
    // probe low from a long suit and keep the guns for later.
    const sure = legal.filter((c) =>
      (cardRank(c) === 14 && cardSuit(c) !== state.trump) ||
      (cardSuit(c) === state.trump && cardRank(c) >= 13));
    if (sure.length && (need >= left - 1 || state.trickNumber >= 2)) return cheapest(sure);
    const low = legal.filter((c) => cardSuit(c) !== state.trump && cardRank(c) <= 10);
    return cheapest(low.length ? low : legal);
  }

  // Following.
  if (need <= 0) {
    // Duck, shedding the most dangerous loser (aces and trumps that could
    // force a win later). Forced to win: take the Lantern bonus with it.
    if (loses.length) return priciest(loses);
    const lanternWin = wins.filter((c) => cardRank(c) === lanternRank);
    return cheapest(lanternWin.length ? lanternWin : wins);
  }
  if (need >= left) {
    if (wins.length) return cheapest(wins);
    return cheapest(loses.length ? loses : legal);
  }
  // Need some tricks, with slack. Let an already-satisfied rival bust.
  if (winnerNow !== null && state.taken[winnerNow] >= (state.bids[winnerNow] ?? 0) && loses.length) {
    return priciest(loses);
  }
  if (wins.length) {
    const cheapWin = cheapest(wins);
    const cheapEnough = cardCost(state, cheapWin) <= 13 || lastToPlay ||
      need >= left - 1 || cardRank(cheapWin) === lanternRank;
    if (cheapEnough) return cheapWin;
  }
  if (loses.length) return priciest(loses);
  return cheapest(wins);
}

function playout(state) {
  let guard = 0;
  while (state.phase === 'play' && guard++ < 64) {
    const p = state.turn;
    playCard(state, p, heuristicCard(state, p));
  }
  return state;
}

function utilityFor(state, player, personalityKey) {
  const result = state.roundResult;
  if (!result) return 0;
  let u = result.delta[player];
  if (result.taken[player] === result.bids[player]) u += 4; // exact is the point
  if (personalityKey === 'gambler') u += state.lanternCatches[player] * 1.2;
  if (personalityKey === 'spoiler') {
    let leader = -1;
    let best = -Infinity;
    for (let p = 0; p < 4; p++) {
      if (p !== player && state.scores[p] - result.delta[p] > best) {
        best = state.scores[p] - result.delta[p];
        leader = p;
      }
    }
    if (leader >= 0) u -= 0.45 * result.delta[leader];
  }
  return u;
}

// Deal the unseen cards into the other hands, respecting inferred voids.
function determinize(state, player, rng) {
  const known = new Set([...state.hands[player], state.lantern, ...state.played]);
  const unseen = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseen.push(c);
  const others = [0, 1, 2, 3].filter((p) => p !== player);
  for (let attempt = 0; attempt < 40; attempt++) {
    const pool = shuffleInPlace(unseen.slice(), rng);
    const hands = { [player]: state.hands[player].slice() };
    let ok = true;
    for (const p of others) {
      hands[p] = [];
      const need = state.hands[p].length;
      for (let i = pool.length - 1; i >= 0 && hands[p].length < need; i--) {
        if (state.voids[p] & (1 << cardSuit(pool[i]))) continue;
        hands[p].push(pool.splice(i, 1)[0]);
      }
      if (hands[p].length < need) { ok = false; break; }
    }
    if (ok) return { hands, undealt: pool };
  }
  // Voids too tight to satisfy by rejection (rare, late round): deal freely.
  const pool = shuffleInPlace(unseen.slice(), rng);
  const hands = { [player]: state.hands[player].slice() };
  for (const p of others) hands[p] = pool.splice(0, state.hands[p].length);
  return { hands, undealt: pool };
}

export function chooseCard(state, player, rng, opts = {}) {
  const legal = legalCards(state, player);
  if (legal.length === 1) return legal[0];
  const personality = PERSONALITIES[player] ?? PERSONALITIES[2];
  const samples = opts.samples ?? personality.playSamples;
  if (!samples) return heuristicCard(state, player);
  const deadline = Date.now() + (opts.timeMs ?? 260);
  const totals = new Map(legal.map((c) => [c, 0]));
  let done = 0;
  for (let s = 0; s < samples; s++) {
    const { hands, undealt } = determinize(state, player, rng);
    for (const card of legal) {
      const sim = clone(state);
      sim.history = [];
      // Copy every sampled hand: each candidate playout mutates its sim,
      // and the sampled deal must survive intact for the next candidate.
      sim.hands = [hands[0].slice(), hands[1].slice(), hands[2].slice(), hands[3].slice()];
      sim.undealt = undealt.slice();
      playCard(sim, player, card);
      playout(sim);
      totals.set(card, totals.get(card) + utilityFor(sim, player, personality.key));
    }
    done++;
    if (done >= 8 && Date.now() > deadline) break;
  }
  let best = legal[0];
  let bestValue = -Infinity;
  for (const card of legal) {
    const value = totals.get(card) / Math.max(1, done);
    if (value > bestValue) { bestValue = value; best = card; }
  }
  return best;
}

export function chooseBid(state, player, rng, opts = {}) {
  const legal = legalBids(state, player);
  const personality = PERSONALITIES[player] ?? PERSONALITIES[2];
  const samples = opts.samples ?? personality.bidSamples;
  if (!samples) return heuristicBid(state, player);
  const deadline = Date.now() + (opts.timeMs ?? 260);
  const known = new Set([...state.hands[player], state.lantern]);
  const unseen = [];
  for (let c = 0; c < 52; c++) if (!known.has(c)) unseen.push(c);
  const hits = new Map(legal.map((b) => [b, 0]));
  const deltaSum = new Map(legal.map((b) => [b, 0]));
  let done = 0;
  for (let s = 0; s < samples; s++) {
    const pool = shuffleInPlace(unseen.slice(), rng);
    const sim = clone(state);
    sim.history = [];
    for (let p = 0; p < 4; p++) {
      if (p !== player) sim.hands[p] = pool.splice(0, state.handSize);
    }
    sim.undealt = pool;
    // Other seats bid heuristically on their sampled hands, hook included;
    // our own bid is the variable, so record tricks taken, then score
    // every candidate bid against that same distribution.
    sim.bids = state.bids.slice();
    sim.turn = state.turn;
    let guard = 0;
    while (sim.phase === 'bid' && guard++ < 8) {
      const p = sim.turn;
      placeBid(sim, p, p === player ? legal[0] : heuristicBid(sim, p));
    }
    playout(sim);
    const taken = sim.taken[player];
    for (const b of legal) {
      if (taken === b) hits.set(b, hits.get(b) + 1);
      const exact = taken === b;
      deltaSum.set(b, deltaSum.get(b) + (exact ? (b === 0 ? 15 : 10 + b) : -Math.abs(b - taken)) + sim.bonus[player]);
    }
    done++;
    if (done >= 12 && Date.now() > deadline) break;
  }
  let best = legal[0];
  let bestValue = -Infinity;
  for (const b of legal) {
    let value = hits.get(b) / Math.max(1, done) + 0.012 * (deltaSum.get(b) / Math.max(1, done));
    if (personality.key === 'gambler') value += 0.018 * b + (b === 0 ? 0.05 : 0);
    if (value > bestValue) { bestValue = value; best = b; }
  }
  // The hook can forbid the favourite; legal already excludes it.
  void forbiddenBid;
  return best;
}
