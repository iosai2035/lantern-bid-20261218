// The Lantern Bid — pure rules engine.
//
// Everything here is plain JSON state plus pure functions state -> state.
// The renderer only reads state; the AI and the headless verifier drive the
// exact same functions the browser UI drives, so a rule cannot behave one
// way on screen and another way in simulation.
//
// The game: exact-bid trick-taking for four players (you + three AI).
// Each round one face-up Lantern card names the trump suit; whoever takes a
// trick containing a card of the Lantern's rank earns a +3 bonus. The dealer
// bids last and may not make the bids total the tricks available (the hook
// rule), so somebody fails every round. Exact bid scores 10 + bid, an exact
// nil scores 15, a miss scores -|bid - taken| (plus any Lantern bonuses).

export const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'];
export const SUIT_GLYPHS = ['♠', '♥', '♦', '♣'];
export const RANK_LABELS = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };
export const ROUND_SIZES = [8, 7, 6, 5, 4, 3, 2, 1, 4, 8];
export const PLAYER_NAMES = ['You', 'Mira', 'Cas', 'Vex'];
export const PLAYER_TAGS = ['the challenger', 'the gambler', 'the calculator', 'the spoiler'];

export function rankLabel(rank) {
  return RANK_LABELS[rank] ?? String(rank);
}
export function cardSuit(card) { return Math.floor(card / 13); }
export function cardRank(card) { return (card % 13) + 2; }
export function cardName(card) {
  return `${rankLabel(cardRank(card))}${SUIT_GLYPHS[cardSuit(card)]}`;
}

// mulberry32, kept as an explicit integer in state so a whole game is
// serialisable and a seed replays it bit for bit.
export function nextRandom(state) {
  state.rngState = (state.rngState + 0x6d2b79f5) >>> 0;
  let t = state.rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function shuffledDeck(state) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(state) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function newGame(seed = 1) {
  const state = {
    seed: seed >>> 0,
    rngState: (seed >>> 0) || 0x9e3779b9,
    round: 0,               // index into ROUND_SIZES
    dealer: 3,              // so the human bids first in round one
    scores: [0, 0, 0, 0],
    history: [],            // per round: {size, bids, taken, delta, lantern}
    phase: 'bid',
    handSize: ROUND_SIZES[0],
    hands: [[], [], [], []],
    undealt: [],
    lantern: -1,
    trump: 0,
    bids: [null, null, null, null],
    taken: [0, 0, 0, 0],
    bonus: [0, 0, 0, 0],    // Lantern +3s collected this round
    lanternCatches: [0, 0, 0, 0],
    trick: [],              // [{player, card}] in play order
    leader: 0,
    turn: 0,
    played: [],             // every card played this round, in order
    takenPiles: [[], [], [], []],
    voids: [0, 0, 0, 0],    // bitmask of suits each player is known void in
    lastTrick: null,        // {plays, winner, lanternBonus} for display
    roundResult: null,
    trickNumber: 0,
  };
  startRound(state);
  return state;
}

export function clone(state) {
  return JSON.parse(JSON.stringify(state));
}

export function sortHand(hand, trump) {
  return hand.slice().sort((a, b) => {
    const sa = cardSuit(a), sb = cardSuit(b);
    const ta = sa === trump ? 0 : 1, tb = sb === trump ? 0 : 1;
    if (ta !== tb) return ta - tb;
    if (sa !== sb) return sa - sb;
    return cardRank(b) - cardRank(a);
  });
}

export function startRound(state) {
  const size = ROUND_SIZES[state.round];
  state.handSize = size;
  const deck = shuffledDeck(state);
  state.hands = [0, 1, 2, 3].map((p) => deck.slice(p * size, (p + 1) * size));
  state.lantern = deck[4 * size];
  state.trump = cardSuit(state.lantern);
  state.undealt = deck.slice(4 * size + 1);
  state.hands = state.hands.map((h) => sortHand(h, state.trump));
  state.bids = [null, null, null, null];
  state.taken = [0, 0, 0, 0];
  state.bonus = [0, 0, 0, 0];
  state.lanternCatches = [0, 0, 0, 0];
  state.trick = [];
  state.played = [];
  state.takenPiles = [[], [], [], []];
  state.voids = [0, 0, 0, 0];
  state.lastTrick = null;
  state.roundResult = null;
  state.trickNumber = 0;
  state.phase = 'bid';
  state.turn = (state.dealer + 1) % 4;
  state.leader = state.turn;
  return state;
}

export function bidOrder(state) {
  return [1, 2, 3, 0].map((o) => (state.dealer + o) % 4);
}

// The hook: the dealer, bidding last, may not make total bids == tricks.
export function forbiddenBid(state, player) {
  if (player !== state.dealer) return null;
  const others = state.bids.reduce((sum, b, p) => (p === player || b === null ? sum : sum + b), 0);
  const hook = state.handSize - others;
  return hook >= 0 && hook <= state.handSize ? hook : null;
}

export function legalBids(state, player) {
  const hook = forbiddenBid(state, player);
  const out = [];
  for (let b = 0; b <= state.handSize; b++) if (b !== hook) out.push(b);
  return out;
}

export function placeBid(state, player, bid) {
  if (state.phase !== 'bid') throw new Error('not bidding phase');
  if (player !== state.turn) throw new Error('not this player to bid');
  if (!legalBids(state, player).includes(bid)) throw new Error(`illegal bid ${bid}`);
  state.bids[player] = bid;
  const order = bidOrder(state);
  const idx = order.indexOf(player);
  if (idx === 3) {
    state.phase = 'play';
    state.leader = order[0];
    state.turn = order[0];
  } else {
    state.turn = order[idx + 1];
  }
  return state;
}

// Single source of truth for legality: UI highlighting, AI and tests all
// ask this function. Follow the led suit if you can.
export function legalCards(state, player) {
  const hand = state.hands[player];
  if (state.trick.length === 0) return hand.slice();
  const led = cardSuit(state.trick[0].card);
  const follow = hand.filter((c) => cardSuit(c) === led);
  return follow.length > 0 ? follow : hand.slice();
}

// How strong a card is inside the current trick; -1 if it cannot win.
export function trickStrength(state, card) {
  if (state.trick.length === 0) return cardRank(card);
  const led = cardSuit(state.trick[0].card);
  const suit = cardSuit(card);
  if (suit === state.trump) return 100 + cardRank(card);
  if (suit === led) return cardRank(card);
  return -1;
}

export function currentWinner(state) {
  let best = null;
  let bestStrength = -Infinity;
  for (const play of state.trick) {
    const s = trickStrength(state, play.card);
    if (s > bestStrength) { bestStrength = s; best = play.player; }
  }
  return best;
}

export function roundScoreFor(bid, taken, bonus) {
  if (taken === bid) return (bid === 0 ? 15 : 10 + bid) + bonus;
  return -Math.abs(bid - taken) + bonus;
}

export function playCard(state, player, card) {
  if (state.phase !== 'play') throw new Error('not play phase');
  if (player !== state.turn) throw new Error('not this player to play');
  if (!legalCards(state, player).includes(card)) throw new Error(`illegal card ${cardName(card)}`);
  const hand = state.hands[player];
  hand.splice(hand.indexOf(card), 1);
  if (state.trick.length > 0 && cardSuit(card) !== cardSuit(state.trick[0].card)) {
    state.voids[player] |= 1 << cardSuit(state.trick[0].card);
  }
  state.trick.push({ player, card });
  state.played.push(card);
  const events = [{ type: 'play', player, card }];
  if (state.trick.length < 4) {
    state.turn = (player + 1) % 4;
    return events;
  }
  // Resolve the trick.
  const winner = currentWinner(state);
  const lanternRank = cardRank(state.lantern);
  const catches = state.trick.some((p) => cardRank(p.card) === lanternRank);
  state.taken[winner] += 1;
  if (catches) {
    state.bonus[winner] += 3;
    state.lanternCatches[winner] += 1;
  }
  for (const p of state.trick) state.takenPiles[winner].push(p.card);
  state.lastTrick = { plays: state.trick.slice(), winner, lanternBonus: catches };
  state.trick = [];
  state.trickNumber += 1;
  state.leader = winner;
  state.turn = winner;
  events.push({ type: 'trick', winner, lanternBonus: catches });
  if (state.hands.every((h) => h.length === 0)) {
    finishRound(state);
    events.push({ type: 'roundEnd', result: state.roundResult });
  }
  return events;
}

export function finishRound(state) {
  const delta = [0, 1, 2, 3].map((p) => roundScoreFor(state.bids[p], state.taken[p], state.bonus[p]));
  for (let p = 0; p < 4; p++) state.scores[p] += delta[p];
  state.roundResult = {
    round: state.round,
    size: state.handSize,
    bids: state.bids.slice(),
    taken: state.taken.slice(),
    bonus: state.bonus.slice(),
    delta,
    lantern: state.lantern,
    scores: state.scores.slice(),
  };
  state.history.push(state.roundResult);
  state.phase = state.round >= ROUND_SIZES.length - 1 ? 'gameOver' : 'roundEnd';
  return state.roundResult;
}

export function nextRound(state) {
  if (state.phase !== 'roundEnd') throw new Error('round not finished');
  state.round += 1;
  state.dealer = (state.dealer + 1) % 4;
  startRound(state);
  return state;
}

// True once a player's taken tricks exactly match their bid (the state
// the pips turn green for); false while bidding or once bust.
export function isExactSoFar(state, player) {
  return state.bids[player] !== null && state.taken[player] === state.bids[player];
}

export function isBust(state, player) {
  return state.bids[player] !== null && state.taken[player] > state.bids[player];
}

export function standings(state) {
  return [0, 1, 2, 3]
    .map((p) => ({ player: p, name: PLAYER_NAMES[p], score: state.scores[p] }))
    .sort((a, b) => b.score - a.score || a.player - b.player);
}

export function gameHash(state) {
  const s = JSON.stringify([state.scores, state.history.map((h) => [h.bids, h.taken, h.delta])]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Every card in exactly one zone: hands, current trick, taken piles,
// undealt, or the Lantern itself.
export function zoneCheck(state) {
  const seen = new Set();
  const zones = [...state.hands, state.trick.map((p) => p.card), ...state.takenPiles, state.undealt, [state.lantern]];
  for (const zone of zones) {
    for (const card of zone) {
      if (seen.has(card)) return { ok: false, why: `card ${card} in two zones` };
      seen.add(card);
    }
  }
  if (seen.size !== 52) return { ok: false, why: `only ${seen.size} cards accounted for` };
  return { ok: true };
}
