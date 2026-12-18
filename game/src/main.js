// Controller for The Lantern Bid: owns the screen state machine, input,
// AI turn scheduling, animation timing and the ?shot= staging used for
// screenshots. All rules live in engine.js; all drawing in render.js.

import {
  PLAYER_NAMES, SUIT_GLYPHS, cardName, cardSuit, legalBids, legalCards,
  newGame, nextRound, placeBid, playCard, startRound, standings,
} from './engine.js';
import { chooseBid, chooseCard, heuristicBid, heuristicCard, makeRng } from './ai.js';
import { H, W, drawScene } from './render.js';
import {
  isMuted, setMuted, sfxBid, sfxBust, sfxClick, sfxDeal, sfxExact,
  sfxIllegal, sfxLantern, sfxLose, sfxPlay, sfxTrickWin, sfxWin,
} from './audio.js';

const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed'));
const shot = params.get('shot');
let seed = Number.isInteger(seedParam) && seedParam > 0 ? seedParam : 20261218;

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
canvas.width = W;
canvas.height = H;
const ctx = canvas.getContext('2d');

let state = newGame(seed);
let aiRng = makeRng(seed ^ 0x5f3759df);
const view = {
  screen: 'title',
  selected: 0,
  hoverCard: null,
  bidChoice: null,
  message: '',
  taunt: null,
  thinking: null,
  anim: null,
  showLastTrick: false,
  help: false,
  muted: false,
  legalSet: null,
  now: performance.now(),
  reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
};
let regions = [];
let busy = false;
let tauntTimer = null;

const TAUNTS = {
  bust: {
    1: ['One too many. Story of my life.', 'The cards flirted, then lied.'],
    2: ['Variance. Noted.', 'The model said otherwise.'],
    3: ['Delicious. Do it again.', 'I only helped a little.'],
  },
  exact: {
    1: ['Called it. Obviously.', 'Fortune favours the bold.'],
    2: ['As computed.', 'Probability, honoured.'],
    3: ['Exact. How dull of me.', 'Fine. This once.'],
  },
  lantern: {
    1: ['The Lantern loves me!', 'Shiny. Mine.'],
    2: ['Bonus captured. +3.', 'Expected value, collected.'],
    3: ['I’ll keep that light.', 'Catch. +3, thank you.'],
  },
};

function say(message) {
  view.message = message;
  statusEl.textContent = message;
}

function taunt(player, kind) {
  const lines = TAUNTS[kind]?.[player];
  if (!lines) return;
  view.taunt = { player, text: lines[Math.floor(aiRng() * lines.length)] };
  clearTimeout(tauntTimer);
  tauntTimer = setTimeout(() => { view.taunt = null; }, 2800);
}

function refreshLegal() {
  view.legalSet = state.phase === 'play' && state.turn === 0
    ? new Set(legalCards(state, 0)) : null;
  if (view.selected >= state.hands[0].length) view.selected = Math.max(0, state.hands[0].length - 1);
}

function animatePlay(player, card) {
  if (view.reducedMotion) return;
  const from = [
    { x: 700, y: 800 }, { x: 262, y: 462 }, { x: 640, y: 230 }, { x: 1018, y: 462 },
  ][player];
  const to = [
    { x: 640, y: 548 }, { x: 512, y: 452 }, { x: 640, y: 356 }, { x: 768, y: 452 },
  ][player];
  view.anim = { card, player, fromX: from.x, fromY: from.y, toX: to.x, toY: to.y, t0: performance.now(), dur: 320 };
  setTimeout(() => { if (view.anim?.card === card) view.anim = null; }, 340);
}

function afterPlay(events, player) {
  const trickEvent = events.find((e) => e.type === 'trick');
  refreshLegal();
  if (!trickEvent) {
    say(state.turn === 0 ? 'Your turn.' : `${PLAYER_NAMES[state.turn]} to play.`);
    scheduleAi();
    return;
  }
  busy = true;
  view.showLastTrick = true;
  const winner = trickEvent.winner;
  if (trickEvent.lanternBonus) {
    sfxLantern();
    if (winner > 0) taunt(winner, 'lantern');
    say(`${PLAYER_NAMES[winner]} takes the trick and the Lantern bonus +3!`);
  } else {
    if (winner === 0) sfxTrickWin();
    say(`${PLAYER_NAMES[winner]} takes the trick.`);
  }
  setTimeout(() => {
    busy = false;
    view.showLastTrick = false;
    if (state.phase === 'roundEnd' || state.phase === 'gameOver') {
      const r = state.roundResult;
      for (let p = 1; p < 4; p++) taunt(p, r.taken[p] === r.bids[p] ? 'exact' : 'bust');
      if (r.taken[0] === r.bids[0]) { sfxExact(); say(r.bids[0] === 0 ? 'Nil made! +15.' : 'Exact bid!'); }
      else { sfxBust(); say(`Bust — bid ${r.bids[0]}, took ${r.taken[0]}.`); }
      // Always show the round card first; after the final round its
      // Continue button reveals the standings (win or loss screen).
      view.screen = 'roundEnd';
    } else {
      say(state.turn === 0 ? 'Your lead.' : `${PLAYER_NAMES[state.turn]} to lead.`);
      scheduleAi();
    }
    refreshLegal();
  }, view.reducedMotion ? 250 : 1150);
  void player;
}

function doPlay(player, card) {
  animatePlay(player, card);
  sfxPlay();
  const events = playCard(state, player, card);
  afterPlay(events, player);
}

function doBid(player, bid) {
  placeBid(state, player, bid);
  sfxBid();
  view.bidChoice = null;
  if (state.phase === 'play') {
    say(`Bids are in: ${state.bids.map((b, p) => `${PLAYER_NAMES[p]} ${b}`).join(' · ')}. ${PLAYER_NAMES[state.turn]} leads.`);
  } else {
    say(`${PLAYER_NAMES[player]} bids ${bid === 0 ? 'nil' : bid}.`);
  }
  refreshLegal();
  scheduleAi();
}

function scheduleAi() {
  if (busy || view.screen !== 'game' || view.help) return;
  if (state.phase !== 'bid' && state.phase !== 'play') return;
  const player = state.turn;
  if (player === 0) {
    if (state.phase === 'bid' && view.bidChoice === null) {
      view.bidChoice = heuristicBid(state, 0);
    }
    refreshLegal();
    return;
  }
  busy = true;
  view.thinking = player;
  const delay = view.reducedMotion ? 60 : 520 + aiRng() * 420;
  setTimeout(() => {
    view.thinking = null;
    busy = false;
    if (view.screen !== 'game') return;
    if (state.phase === 'bid' && state.turn === player) {
      doBid(player, chooseBid(state, player, aiRng));
    } else if (state.phase === 'play' && state.turn === player) {
      doPlay(player, chooseCard(state, player, aiRng));
    }
  }, delay);
}

function startGame(newSeed) {
  seed = newSeed;
  state = newGame(seed);
  aiRng = makeRng(seed ^ 0x5f3759df);
  view.screen = 'game';
  view.taunt = null;
  view.anim = null;
  view.showLastTrick = false;
  busy = false;
  sfxDeal();
  say(`Round 1. The Lantern is ${cardName(state.lantern)} — ${SUIT_GLYPHS[state.trump]} are trump. Your bid.`);
  refreshLegal();
  scheduleAi();
}

function handleAction(region) {
  const { action, data } = region;
  if (action === 'mute') {
    setMuted(!isMuted());
    view.muted = isMuted();
    return;
  }
  if (action === 'help') { view.help = true; return; }
  if (action === 'closeHelp') { view.help = false; sfxClick(); scheduleAi(); return; }
  if (view.help) return;
  if (action === 'start') { sfxClick(); startGame(seed); return; }
  if (action === 'new') { sfxClick(); startGame((Date.now() % 900000) + 1000); return; }
  if (action === 'again') { sfxClick(); startGame((Date.now() % 900000) + 1000); return; }
  if (action === 'continue') {
    sfxClick();
    if (state.phase === 'gameOver') {
      view.screen = 'gameOver';
      const won = standings(state)[0].player === 0;
      if (won) sfxWin(); else sfxLose();
      say(won ? 'You win the Lantern!' : `${standings(state)[0].name} wins the Lantern.`);
    } else {
      nextRound(state);
      view.screen = 'game';
      sfxDeal();
      say(`Round ${state.round + 1}. Lantern ${cardName(state.lantern)} — ${SUIT_GLYPHS[state.trump]} trump.`);
      refreshLegal();
      scheduleAi();
    }
    return;
  }
  if (busy || view.screen !== 'game') return;
  if (action === 'bid' && state.phase === 'bid' && state.turn === 0) {
    if (region.forbidden) {
      sfxIllegal();
      say('Hooked! As dealer your bid may not make the total equal the tricks.');
      return;
    }
    doBid(0, data);
    return;
  }
  if (action === 'card' && state.phase === 'play' && state.turn === 0) {
    if (!legalCards(state, 0).includes(data)) {
      sfxIllegal();
      const led = cardSuit(state.trick[0].card);
      say(`You must follow ${SUIT_GLYPHS[led]} if you can.`);
      return;
    }
    doPlay(0, data);
  }
}

function pointerPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (W / rect.width),
    y: (event.clientY - rect.top) * (H / rect.height),
  };
}

function regionAt(x, y) {
  for (let i = regions.length - 1; i >= 0; i--) {
    const r = regions[i];
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r;
  }
  return null;
}

canvas.addEventListener('pointermove', (event) => {
  const { x, y } = pointerPos(event);
  const r = regionAt(x, y);
  view.hoverCard = r?.action === 'card' ? r.data : null;
  canvas.style.cursor = r ? 'pointer' : 'default';
});
canvas.addEventListener('pointerdown', (event) => {
  const { x, y } = pointerPos(event);
  const r = regionAt(x, y);
  if (r) handleAction(r);
});

window.addEventListener('keydown', (event) => {
  if (view.help) {
    if (event.key === 'Escape' || event.key === 'Enter') { view.help = false; scheduleAi(); }
    return;
  }
  if (view.screen === 'title' && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    startGame(seed);
    return;
  }
  if ((view.screen === 'roundEnd' || view.screen === 'gameOver') && event.key === 'Enter') {
    handleAction({ action: view.screen === 'gameOver' ? 'again' : 'continue' });
    return;
  }
  if (view.screen !== 'game' || busy) return;
  if (state.phase === 'bid' && state.turn === 0) {
    const legal = legalBids(state, 0);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      let idx = legal.indexOf(view.bidChoice ?? legal[0]);
      idx = (idx + dir + legal.length) % legal.length;
      view.bidChoice = legal[idx];
      sfxClick();
    } else if (event.key === 'Enter' && view.bidChoice !== null) {
      doBid(0, view.bidChoice);
    } else if (/^[0-8]$/.test(event.key)) {
      const b = Number(event.key);
      if (legal.includes(b)) doBid(0, b);
      else { sfxIllegal(); say('Hooked! That bid is forbidden for the dealer.'); }
    }
    return;
  }
  if (state.phase === 'play' && state.turn === 0) {
    const n = state.hands[0].length;
    if (event.key === 'ArrowLeft') view.selected = (view.selected - 1 + n) % n;
    else if (event.key === 'ArrowRight') view.selected = (view.selected + 1) % n;
    else if (event.key === 'Enter') {
      const card = state.hands[0][view.selected];
      handleAction({ action: 'card', data: card });
    } else if (/^[1-8]$/.test(event.key)) {
      const idx = Number(event.key) - 1;
      if (idx < n) handleAction({ action: 'card', data: state.hands[0][idx] });
    }
  }
});

// ---- Screenshot staging: real engine states, reached by playing. ----
function stageShot(kind) {
  view.reducedMotion = true;
  if (kind === 'cover') {
    state = newGame(seed);
    view.screen = 'title';
    say('The Lantern Bid — bid exactly.');
  } else if (kind === 'bid') {
    state = newGame(seed);
    state.dealer = 0; // human deals, so bids last and the hook bites
    state.round = 0;
    startRound(state);
    const rng = makeRng(seed ^ 0x1234);
    while (state.phase === 'bid' && state.turn !== 0) {
      placeBid(state, state.turn, chooseBid(state, state.turn, rng, { samples: 60 }));
    }
    view.screen = 'game';
    view.bidChoice = heuristicBid(state, 0);
    say('You deal — the hook forbids one bid. Choose exactly.');
  } else if (kind === 'trick') {
    // Search nearby seeds for a legible mid-trick moment in round three
    // (so the scoreboard is alive): a couple of tricks gone, two or
    // three cards down, human to play and forced to follow suit, so
    // legal/illegal highlighting reads clearly.
    let found = null;
    for (let k = 0; k < 400 && !found; k++) {
      const s = newGame(seed + k);
      for (let r = 0; r < 2; r++) {
        while (s.phase === 'bid') placeBid(s, s.turn, heuristicBid(s, s.turn));
        while (s.phase === 'play') playCard(s, s.turn, heuristicCard(s, s.turn));
        if (s.phase === 'roundEnd') nextRound(s);
      }
      while (s.phase === 'bid') placeBid(s, s.turn, heuristicBid(s, s.turn));
      let guard = 0;
      while (s.phase === 'play' && guard++ < 40) {
        if (s.turn === 0 && s.trick.length >= 2 && s.trickNumber >= 2 &&
            s.bids[0] > 0 && legalCards(s, 0).length < s.hands[0].length &&
            legalCards(s, 0).length >= 2) {
          found = s;
          break;
        }
        playCard(s, s.turn, heuristicCard(s, s.turn));
      }
    }
    state = found ?? newGame(seed);
    view.screen = 'game';
    view.taunt = { player: 3, text: 'Careful. One too many…' };
    say('Follow suit — the lit cards are legal.');
  } else if (kind === 'end' || kind === 'loss') {
    // Full games against the real Monte Carlo rivals (light sampling so
    // staging stays quick), the human seat played by the same Monte Carlo
    // at calculator strength — a skilled player's game, honestly reached.
    let found = null;
    for (let k = 0; k < 300 && !found; k++) {
      const s = newGame(seed + k * 31);
      const rng = makeRng(seed + k * 7 + 1);
      while (s.phase !== 'gameOver') {
        while (s.phase === 'bid') {
          placeBid(s, s.turn, chooseBid(s, s.turn, rng, { samples: 20, timeMs: 1e9 }));
        }
        while (s.phase === 'play') {
          playCard(s, s.turn, chooseCard(s, s.turn, rng, { samples: 20, timeMs: 1e9 }));
        }
        if (s.phase === 'roundEnd') nextRound(s);
      }
      const table = standings(s);
      const rank = table.findIndex((row) => row.player === 0);
      const margin = table[0].score - table[1].score;
      if (kind === 'end' && rank === 0 && margin <= 42) found = s;
      if (kind === 'loss' && rank >= 2) found = s;
    }
    state = found ?? newGame(seed);
    view.screen = 'gameOver';
    say(kind === 'end' ? 'You win the Lantern!' : 'The Lantern goes to a rival.');
  }
  refreshLegal();
  window.__state = state;
}

if (shot) stageShot(shot);
else {
  say('The Lantern Bid — bid exactly, one trick too many busts you.');
  refreshLegal();
}

function frame(now) {
  view.now = now;
  regions = drawScene(ctx, state, view);
  if (shot && !window.__shotReady) window.__shotReady = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
