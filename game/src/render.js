// Canvas renderer for The Lantern Bid. It only reads engine state (plus a
// small view object for selection/animation/screen) and returns the list of
// clickable regions it drew, so mouse, touch and keyboard all act on the
// same geometry the player sees. Logical size is fixed at 1280x896 and
// scaled to fit the window, which keeps screenshots and layout identical.

import {
  PLAYER_NAMES, PLAYER_TAGS, SUIT_GLYPHS, cardName, cardRank, cardSuit,
  currentWinner, forbiddenBid, isBust, isExactSoFar, rankLabel, standings,
} from './engine.js';

export const W = 1280;
export const H = 896;

const INK = '#f3ead8';
const DIM = '#b8ab90';
const GOLD = '#e8b34b';
const FELT = '#14532d';
const SEAT_POS = [
  { x: 640, y: 806 },   // you, bottom
  { x: 148, y: 438 },   // Mira, left
  { x: 640, y: 138 },   // Cas, top
  { x: 1132, y: 438 },  // Vex, right
];
const SEAT_COLORS = ['#e8b34b', '#e0655a', '#5aa7e0', '#9a7ee0'];
const TRICK_POS = [
  { x: 640, y: 548 },
  { x: 512, y: 452 },
  { x: 640, y: 356 },
  { x: 768, y: 452 },
];

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, { font = '16px system-ui, sans-serif', color = INK, align = 'center', baseline = 'middle' } = {}) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
}

export function drawCard(ctx, card, x, y, w, h, opts = {}) {
  const suit = cardSuit(card);
  const rank = cardRank(card);
  const red = suit === 1 || suit === 2;
  const color = red ? '#b3273a' : '#1d2733';
  ctx.save();
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;
  if (opts.rotate) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(opts.rotate);
    ctx.translate(-w / 2, -h / 2);
    x = 0; y = 0;
  }
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = opts.glow ? 22 : 8;
  ctx.shadowOffsetY = 4;
  if (opts.glow) ctx.shadowColor = 'rgba(232,179,75,0.85)';
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, '#fffdf6');
  grad.addColorStop(1, '#efe6d2');
  rr(ctx, x, y, w, h, Math.min(12, w * 0.1));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = opts.glow ? GOLD : '#8a7a5c';
  ctx.lineWidth = opts.glow ? 3.5 : 1.6;
  ctx.stroke();
  // Corner indices, big enough to read at thumbnail size.
  const corner = Math.round(w * 0.30);
  text(ctx, rankLabel(rank), x + w * 0.17, y + h * 0.13, { font: `700 ${corner}px Georgia, serif`, color });
  text(ctx, SUIT_GLYPHS[suit], x + w * 0.17, y + h * 0.13 + corner * 0.95, { font: `${Math.round(corner * 0.85)}px Georgia, serif`, color });
  text(ctx, rankLabel(rank), x + w * 0.83, y + h * 0.87, { font: `700 ${corner}px Georgia, serif`, color });
  text(ctx, SUIT_GLYPHS[suit], x + w * 0.83, y + h * 0.87 - corner * 0.95, { font: `${Math.round(corner * 0.85)}px Georgia, serif`, color });
  // Centre: face cards get a medallion, number cards a bold suit pip.
  if (rank >= 11) {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, w * 0.27, 0, Math.PI * 2);
    ctx.fillStyle = red ? '#f6d9dc' : '#d9e2ee';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, rankLabel(rank), x + w / 2, y + h / 2 - h * 0.02, { font: `700 ${Math.round(w * 0.42)}px Georgia, serif`, color });
    text(ctx, SUIT_GLYPHS[suit], x + w / 2, y + h / 2 + h * 0.17, { font: `${Math.round(w * 0.24)}px Georgia, serif`, color });
  } else {
    text(ctx, SUIT_GLYPHS[suit], x + w / 2, y + h / 2, { font: `${Math.round(w * 0.62)}px Georgia, serif`, color });
  }
  if (opts.lanternRank) {
    // A tiny lantern dot: this card's rank is tonight's bonus rank.
    ctx.beginPath();
    ctx.arc(x + w * 0.84, y + h * 0.10, Math.max(5, w * 0.065), 0, Math.PI * 2);
    ctx.fillStyle = GOLD;
    ctx.fill();
    ctx.strokeStyle = '#7a5410';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
  if (opts.dim) {
    rr(ctx, x, y, w, h, Math.min(12, w * 0.1));
    ctx.fillStyle = 'rgba(10,14,20,0.52)';
    ctx.fill();
  }
  ctx.restore();
}

export function drawCardBack(ctx, x, y, w, h, rotate = 0) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(rotate);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  grad.addColorStop(0, '#5b2333');
  grad.addColorStop(1, '#2c1a3e');
  rr(ctx, -w / 2, -h / 2, w, h, Math.min(10, w * 0.12));
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#c9a86a';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  rr(ctx, -w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 7);
  ctx.strokeStyle = 'rgba(232,179,75,0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  text(ctx, '✦', 0, 0, { font: `${Math.round(w * 0.5)}px Georgia, serif`, color: GOLD });
  ctx.restore();
}

function drawBackground(ctx, view) {
  const grad = ctx.createRadialGradient(640, 420, 120, 640, 460, 900);
  grad.addColorStop(0, '#1c2f3a');
  grad.addColorStop(0.55, '#12222e');
  grad.addColorStop(1, '#08141d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Hanging paper lanterns, purely decorative, gentle sway unless the
  // player prefers reduced motion.
  const sway = view.reducedMotion ? 0 : Math.sin(view.now / 1600) * 4;
  const lanterns = [[52, 120, 22], [1228, 120, 22], [300, 36, 14], [980, 36, 14]];
  for (const [x, y, r] of lanterns) {
    const lx = x + sway * (r / 26);
    ctx.strokeStyle = 'rgba(232,179,75,0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(lx, y - r);
    ctx.stroke();
    const glow = ctx.createRadialGradient(lx, y, 2, lx, y, r * 2.6);
    glow.addColorStop(0, 'rgba(255,190,80,0.50)');
    glow.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(lx, y, r * 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(lx, y, r * 0.82, r, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#e8933a';
    ctx.fill();
    ctx.strokeStyle = '#9a5a14';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(lx, y, r * 0.38, r, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(154,90,20,0.7)';
    ctx.stroke();
  }
  // The table: wooden rim, green felt, brass inlay ring.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  ctx.beginPath();
  ctx.ellipse(640, 462, 512, 272, 0, 0, Math.PI * 2);
  const wood = ctx.createLinearGradient(128, 190, 1152, 734);
  wood.addColorStop(0, '#6b4226');
  wood.addColorStop(0.5, '#4a2c17');
  wood.addColorStop(1, '#5d3820');
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  ctx.ellipse(640, 462, 482, 246, 0, 0, Math.PI * 2);
  const felt = ctx.createRadialGradient(640, 430, 80, 640, 462, 560);
  felt.addColorStop(0, '#1d6a3c');
  felt.addColorStop(1, FELT);
  ctx.fillStyle = felt;
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,179,75,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(640, 462, 452, 222, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawPips(ctx, state, player, cx, y) {
  const bid = state.bids[player];
  if (bid === null) {
    text(ctx, 'bidding…', cx, y, { font: 'italic 14px Georgia, serif', color: DIM });
    return;
  }
  const taken = state.taken[player];
  const total = Math.max(bid, taken, 1);
  const spacing = 17;
  const startX = cx - ((total - 1) * spacing) / 2;
  for (let i = 0; i < total; i++) {
    const x = startX + i * spacing;
    ctx.beginPath();
    ctx.arc(x, y, 6.4, 0, Math.PI * 2);
    if (i < taken) {
      ctx.fillStyle = taken > bid ? '#e0655a' : GOLD;
      ctx.fill();
    }
    if (i < bid) {
      ctx.strokeStyle = taken === bid && state.phase !== 'bid' ? '#7ee2a0' : INK;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    } else if (i >= taken) {
      ctx.strokeStyle = 'rgba(243,234,216,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }
  const label = isBust(state, player) ? `BUST ${taken}/${bid}` : `${taken} of ${bid}`;
  text(ctx, label, cx, y + 19, {
    font: '700 13px system-ui, sans-serif',
    color: isBust(state, player) ? '#ff9a8f' : isExactSoFar(state, player) && bid > 0 ? '#7ee2a0' : DIM,
  });
}

function drawSeat(ctx, state, view, player) {
  const pos = SEAT_POS[player];
  const isTurn = state.turn === player && (state.phase === 'bid' || state.phase === 'play');
  const panelW = player === 0 ? 216 : 196;
  const panelH = 96;
  const x = player === 0 ? 18 : pos.x - panelW / 2;
  const y = player === 0 ? 742 : pos.y - panelH / 2;
  ctx.save();
  if (isTurn) {
    ctx.shadowColor = 'rgba(232,179,75,0.8)';
    ctx.shadowBlur = 20;
  }
  rr(ctx, x, y, panelW, panelH, 14);
  ctx.fillStyle = 'rgba(10,20,28,0.88)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = isTurn ? GOLD : 'rgba(201,168,106,0.45)';
  ctx.lineWidth = isTurn ? 2.6 : 1.4;
  ctx.stroke();
  ctx.restore();
  // Avatar medallion with initial.
  ctx.beginPath();
  ctx.arc(x + 34, y + 34, 24, 0, Math.PI * 2);
  ctx.fillStyle = SEAT_COLORS[player];
  ctx.fill();
  ctx.strokeStyle = '#0a141c';
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, PLAYER_NAMES[player][0], x + 34, y + 35, { font: '700 26px Georgia, serif', color: '#14100a' });
  text(ctx, PLAYER_NAMES[player], x + 68, y + 24, { font: '700 21px Georgia, serif', align: 'left' });
  text(ctx, PLAYER_TAGS[player], x + 68, y + 45, { font: 'italic 13px Georgia, serif', color: DIM, align: 'left' });
  text(ctx, `${state.scores[player]} pts`, x + panelW - 12, y + 24, { font: '700 19px system-ui, sans-serif', color: GOLD, align: 'right' });
  if (state.dealer === player) {
    ctx.beginPath();
    ctx.arc(x + panelW - 20, y + 48, 11, 0, Math.PI * 2);
    ctx.fillStyle = INK;
    ctx.fill();
    text(ctx, 'D', x + panelW - 20, y + 49, { font: '700 13px system-ui, sans-serif', color: '#14100a' });
  }
  drawPips(ctx, state, player, x + panelW / 2, y + 70);
  if (view.thinking === player) {
    text(ctx, 'thinking…', x + panelW / 2, y - 14, { font: 'italic 15px Georgia, serif', color: GOLD });
  }
  if (view.taunt && view.taunt.player === player) {
    const tw = Math.max(150, view.taunt.text.length * 7.4 + 26);
    const tx = Math.min(Math.max(pos.x - tw / 2, 8), W - tw - 8);
    const ty = player === 2 ? y + panelH + 10 : y - 52;
    rr(ctx, tx, ty, tw, 40, 12);
    ctx.fillStyle = '#fff8e8';
    ctx.fill();
    ctx.strokeStyle = '#8a7a5c';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    text(ctx, view.taunt.text, tx + tw / 2, ty + 21, { font: 'italic 16px Georgia, serif', color: '#33270f' });
  }
}

function drawOpponentHand(ctx, state, player) {
  const n = state.hands[player].length;
  if (n === 0) return;
  if (player === 2) {
    const w = 46, h = 66, spacing = Math.min(34, 300 / Math.max(1, n));
    const startX = 640 - ((n - 1) * spacing) / 2 - w / 2;
    for (let i = 0; i < n; i++) drawCardBack(ctx, startX + i * spacing, 196, w, h, (i - (n - 1) / 2) * 0.03);
  } else {
    const w = 46, h = 66;
    const cx = player === 1 ? 262 : 1018;
    const spacing = Math.min(30, 240 / Math.max(1, n));
    const startY = 462 - ((n - 1) * spacing) / 2 - h / 2;
    for (let i = 0; i < n; i++) {
      drawCardBack(ctx, cx - w / 2, startY + i * spacing, w, h, (player === 1 ? 1 : -1) * 0.06);
    }
  }
  const pos = SEAT_POS[player];
  const labelY = player === 2 ? 282 : 462 + 150;
  const labelX = player === 2 ? 640 : (player === 1 ? 262 : 1018);
  void pos;
  text(ctx, `${n} card${n === 1 ? '' : 's'}`, labelX, labelY, { font: '13px system-ui, sans-serif', color: 'rgba(243,234,216,0.75)' });
}

function drawLantern(ctx, state) {
  const x = 318, y = 268, w = 78, h = 110;
  const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 8, x + w / 2, y + h / 2, 130);
  glow.addColorStop(0, 'rgba(255,190,80,0.42)');
  glow.addColorStop(1, 'rgba(255,190,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - 70, y - 70, w + 140, h + 140);
  drawCard(ctx, state.lantern, x, y, w, h, { rotate: -0.07, glow: true });
  const suit = SUIT_GLYPHS[state.trump];
  const red = state.trump === 1 || state.trump === 2;
  text(ctx, '🏮 LANTERN', x + w / 2, y - 26, { font: '700 16px system-ui, sans-serif', color: GOLD });
  text(ctx, `${suit} trump`, x + w / 2, y + h + 22, { font: `700 19px Georgia, serif`, color: red ? '#ff9a8f' : INK });
  text(ctx, `catch a ${rankLabel(cardRank(state.lantern))} trick: +3`, x + w / 2, y + h + 45, { font: '14px system-ui, sans-serif', color: DIM });
}

function drawTrick(ctx, state, view) {
  const plays = state.trick.length ? state.trick : (view.showLastTrick && state.lastTrick ? state.lastTrick.plays : []);
  if (!plays.length) {
    if (state.phase === 'play') {
      text(ctx, state.turn === 0 ? 'Your lead — pick a card' : `${PLAYER_NAMES[state.leader]} to lead`,
        640, 452, { font: 'italic 19px Georgia, serif', color: 'rgba(243,234,216,0.8)' });
    }
    return;
  }
  const winner = state.trick.length ? currentWinner(state) : state.lastTrick.winner;
  for (const play of plays) {
    if (view.anim && view.anim.card === play.card && view.anim.player === play.player) continue;
    const pos = TRICK_POS[play.player];
    const w = 94, h = 132;
    drawCard(ctx, play.card, pos.x - w / 2, pos.y - h / 2, w, h, {
      glow: play.player === winner,
      lanternRank: cardRank(play.card) === cardRank(state.lantern),
    });
    text(ctx, PLAYER_NAMES[play.player], pos.x, pos.y + h / 2 + 16, {
      font: '700 14px system-ui, sans-serif',
      color: play.player === winner ? GOLD : DIM,
    });
    if (play.player === winner) {
      text(ctx, state.trick.length === 4 || !state.trick.length ? '★ takes it' : '★ winning',
        pos.x, pos.y + h / 2 + 36, { font: '700 15px system-ui, sans-serif', color: GOLD });
    }
  }
  if (!state.trick.length && state.lastTrick?.lanternBonus) {
    text(ctx, '🏮 Lantern bonus +3!', 640, 452, { font: '700 24px Georgia, serif', color: GOLD });
  }
}

function drawHumanHand(ctx, state, view, regions) {
  const hand = state.hands[0];
  const n = hand.length;
  if (n === 0) return;
  const w = 108, h = 152;
  const spacing = n === 1 ? 0 : Math.min(112, 820 / (n - 1 || 1));
  const totalW = w + spacing * (n - 1);
  const startX = 700 - totalW / 2;
  const baseY = 710;
  hand.forEach((card, i) => {
    const legal = view.legalSet ? view.legalSet.has(card) : true;
    const isSelected = view.selected === i;
    const isHover = view.hoverCard === card;
    let lift = 0;
    if (state.phase === 'play' && state.turn === 0 && legal) lift = 16;
    if (isHover && legal) lift += 10;
    if (isSelected) lift += 22;
    const x = startX + i * spacing;
    const y = baseY - lift;
    drawCard(ctx, card, x, y, w, h, {
      dim: state.phase === 'play' && state.turn === 0 && !legal,
      glow: isSelected || (isHover && legal),
      lanternRank: cardRank(card) === cardRank(state.lantern),
    });
    if (state.phase === 'play' && state.turn === 0) {
      text(ctx, String(i + 1), x + w / 2, baseY + h + 14, { font: '700 13px system-ui, sans-serif', color: legal ? GOLD : 'rgba(184,171,144,0.5)' });
    }
    regions.push({ x, y, w, h, action: 'card', data: card, index: i });
  });
}

function drawTopBar(ctx, state, view, regions) {
  text(ctx, '🏮 The Lantern Bid', 24, 34, { font: '700 27px Georgia, serif', color: GOLD, align: 'left' });
  const roundLabel = `Round ${state.round + 1} of 10 · ${state.handSize} trick${state.handSize === 1 ? '' : 's'} · trump ${SUIT_GLYPHS[state.trump]}`;
  text(ctx, roundLabel, 640, 30, { font: '700 19px system-ui, sans-serif' });
  const scoreLine = [0, 1, 2, 3].map((p) => `${PLAYER_NAMES[p]} ${state.scores[p]}`).join('   ·   ');
  text(ctx, scoreLine, 640, 58, { font: '16px system-ui, sans-serif', color: DIM });
  const buttons = [
    { label: view.muted ? '🔇' : '🔊', action: 'mute' },
    { label: '? Help', action: 'help' },
    { label: '↻ New game', action: 'new' },
  ];
  let bx = W - 24;
  for (const b of buttons.slice().reverse()) {
    const bw = b.action === 'mute' ? 52 : b.action === 'help' ? 84 : 118;
    bx -= bw;
    rr(ctx, bx, 14, bw, 40, 10);
    ctx.fillStyle = 'rgba(10,20,28,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(201,168,106,0.5)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    text(ctx, b.label, bx + bw / 2, 35, { font: '16px system-ui, sans-serif' });
    regions.push({ x: bx, y: 14, w: bw, h: 40, action: b.action });
    bx -= 10;
  }
  if (view.message && (view.screen === 'game' || view.screen === 'roundEnd')) {
    text(ctx, view.message, 640, 92, { font: 'italic 19px Georgia, serif', color: '#ffe9b8' });
  }
}

function drawBidPanel(ctx, state, view, regions) {
  const hook = forbiddenBid(state, 0);
  const bidsSoFar = state.bids.map((b, p) => b === null ? null : `${PLAYER_NAMES[p]} ${b}`).filter(Boolean).join(' · ');
  const panelW = 640, panelH = 128;
  const x = 640 - panelW / 2, y = 538;
  rr(ctx, x, y, panelW, panelH, 18);
  ctx.fillStyle = 'rgba(8,16,24,0.94)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  text(ctx, 'Your bid — exactly how many tricks will you take?', 640, y + 28, { font: '700 22px Georgia, serif' });
  text(ctx, bidsSoFar ? `Bids so far: ${bidsSoFar}` : 'You bid first this round.', 640, y + 54, { font: '15px system-ui, sans-serif', color: DIM });
  const count = state.handSize + 1;
  const bw = Math.min(62, (panelW - 60) / count - 8);
  const totalW = count * bw + (count - 1) * 8;
  let bx = 640 - totalW / 2;
  for (let b = 0; b <= state.handSize; b++) {
    const forbidden = b === hook;
    const selected = view.bidChoice === b;
    rr(ctx, bx, y + 70, bw, 44, 10);
    ctx.fillStyle = forbidden ? 'rgba(90,30,30,0.85)' : selected ? GOLD : 'rgba(29,106,60,0.9)';
    ctx.fill();
    ctx.strokeStyle = forbidden ? '#e0655a' : INK;
    ctx.lineWidth = selected ? 3 : 1.4;
    ctx.stroke();
    text(ctx, b === 0 ? 'Nil' : String(b), bx + bw / 2, y + 93, {
      font: '700 20px system-ui, sans-serif',
      color: forbidden ? '#ff9a8f' : selected ? '#14100a' : INK,
    });
    if (forbidden) {
      ctx.strokeStyle = '#ff6b5e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx + 6, y + 108);
      ctx.lineTo(bx + bw - 6, y + 76);
      ctx.stroke();
    }
    regions.push({ x: bx, y: y + 70, w: bw, h: 44, action: 'bid', data: b, forbidden });
    bx += bw + 8;
  }
  if (hook !== null) {
    text(ctx, `🪝 Hook rule: as dealer you may not bid ${hook} — the bids must not total ${state.handSize}.`,
      640, y + panelH + 18, { font: '700 15px system-ui, sans-serif', color: '#ff9a8f' });
  }
}

function button(ctx, regions, x, y, w, h, label, action, primary = true) {
  rr(ctx, x, y, w, h, 14);
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  if (primary) { grad.addColorStop(0, '#f0c05a'); grad.addColorStop(1, '#c98f22'); }
  else { grad.addColorStop(0, '#2a4a3a'); grad.addColorStop(1, '#1d3a2c'); }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = primary ? '#7a5410' : 'rgba(201,168,106,0.6)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  text(ctx, label, x + w / 2, y + h / 2 + 1, {
    font: '700 23px Georgia, serif', color: primary ? '#241a05' : INK,
  });
  regions.push({ x, y, w, h, action });
}

function drawTitle(ctx, state, view, regions) {
  ctx.fillStyle = 'rgba(5,11,17,0.50)';
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.shadowColor = 'rgba(232,179,75,0.65)';
  ctx.shadowBlur = 26;
  text(ctx, 'The Lantern Bid', 640, 188, { font: '700 84px Georgia, serif', color: '#ffe9b8' });
  ctx.restore();
  text(ctx, 'Bid exactly — one trick too many busts you. The Lantern names trump; catch its rank for +3.',
    640, 240, { font: 'italic 24px Georgia, serif', color: INK });
  text(ctx, 'Exact-bid trick-taking against three honest AI rivals · 10 rounds · the dealer is hooked',
    640, 272, { font: '17px system-ui, sans-serif', color: DIM });
  const rivals = [
    ['Mira', 'the gambler', 'Bids a trick heavy,\nchases the nil.', '#e0655a'],
    ['Cas', 'the calculator', 'Monte Carlo on every\ncard. No peeking.', '#5aa7e0'],
    ['Vex', 'the spoiler', 'Plays to bust whoever\nleads the table.', '#9a7ee0'],
  ];
  rivals.forEach(([name, tag, blurb, color], i) => {
    const x = 640 + (i - 1) * 300 - 132;
    const y = 306;
    rr(ctx, x, y, 264, 150, 16);
    ctx.fillStyle = 'rgba(10,20,28,0.92)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 132, y + 42, 27, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    text(ctx, name[0], x + 132, y + 43, { font: '700 30px Georgia, serif', color: '#14100a' });
    text(ctx, `${name} · ${tag}`, x + 132, y + 92, { font: '700 19px Georgia, serif' });
    blurb.split('\n').forEach((line, li) =>
      text(ctx, line, x + 132, y + 118 + li * 21, { font: '15px system-ui, sans-serif', color: DIM }));
  });
  text(ctx, 'Exact bid: 10 + bid   ·   Exact nil: 15   ·   Miss: −|bid − taken|   ·   Lantern catch: +3',
    640, 492, { font: '700 18px system-ui, sans-serif', color: GOLD });
  button(ctx, regions, 640 - 170, 524, 340, 68, '▶  Take your seat', 'start');
  text(ctx, 'Mouse or touch to play · ← → + Enter, or number keys · follow suit if you can',
    640, 624, { font: '15px system-ui, sans-serif', color: DIM });
  text(ctx, `Seed ${state.seed} — add ?seed= to replay a game`, 640, 650, { font: '13px system-ui, sans-serif', color: 'rgba(184,171,144,0.7)' });
  void view;
}

function drawRoundEnd(ctx, state, regions) {
  const r = state.roundResult;
  if (!r) return;
  ctx.fillStyle = 'rgba(5,11,17,0.55)';
  ctx.fillRect(0, 0, W, H);
  const panelW = 720, panelH = 430;
  const x = 640 - panelW / 2, y = 218;
  rr(ctx, x, y, panelW, panelH, 20);
  ctx.fillStyle = 'rgba(9,18,26,0.97)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  text(ctx, `Round ${r.round + 1} — ${r.size} trick${r.size === 1 ? '' : 's'}`, 640, y + 44, { font: '700 34px Georgia, serif', color: '#ffe9b8' });
  const cols = [x + 150, x + 300, x + 410, x + 520, x + 630];
  ['Player', 'Bid', 'Taken', 'Round', 'Total'].forEach((h, i) =>
    text(ctx, h, cols[i], y + 92, { font: '700 16px system-ui, sans-serif', color: DIM }));
  [0, 1, 2, 3].forEach((p, row) => {
    const ry = y + 132 + row * 52;
    const exact = r.taken[p] === r.bids[p];
    if (p === 0) {
      rr(ctx, x + 36, ry - 23, panelW - 72, 46, 10);
      ctx.fillStyle = 'rgba(232,179,75,0.14)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(cols[0] - 74, ry, 17, 0, Math.PI * 2);
    ctx.fillStyle = SEAT_COLORS[p];
    ctx.fill();
    text(ctx, PLAYER_NAMES[p][0], cols[0] - 74, ry + 1, { font: '700 18px Georgia, serif', color: '#14100a' });
    text(ctx, PLAYER_NAMES[p], cols[0] - 48, ry, { font: '700 21px Georgia, serif', align: 'left' });
    text(ctx, r.bids[p] === 0 ? 'Nil' : String(r.bids[p]), cols[1], ry, { font: '21px system-ui, sans-serif' });
    text(ctx, String(r.taken[p]), cols[2], ry, { font: '21px system-ui, sans-serif' });
    const deltaLabel = `${r.delta[p] >= 0 ? '+' : ''}${r.delta[p]}${r.bonus[p] ? ` (🏮+${r.bonus[p]})` : ''}`;
    text(ctx, deltaLabel, cols[3], ry, { font: '700 21px system-ui, sans-serif', color: exact ? '#7ee2a0' : '#ff9a8f' });
    text(ctx, String(r.scores[p]), cols[4], ry, { font: '700 23px system-ui, sans-serif', color: GOLD });
    text(ctx, exact ? (r.bids[p] === 0 ? 'NIL!' : 'EXACT') : 'bust', x + panelW - 52, ry,
      { font: '700 14px system-ui, sans-serif', color: exact ? '#7ee2a0' : '#ff9a8f' });
  });
  button(ctx, regions, 640 - 150, y + panelH - 76, 300, 56,
    state.phase === 'gameOver' ? 'See final standings' : `Deal round ${r.round + 2}  →`, 'continue');
}

function drawGameOver(ctx, state, regions) {
  const table = standings(state);
  const youWon = table[0].player === 0;
  ctx.fillStyle = 'rgba(5,11,17,0.82)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, youWon ? '🏆' : '🏮', 640, 92, { font: '50px Georgia, serif' });
  ctx.save();
  ctx.shadowColor = youWon ? 'rgba(232,179,75,0.8)' : 'rgba(120,140,180,0.5)';
  ctx.shadowBlur = 24;
  text(ctx, youWon ? 'You win the Lantern!' : `${table[0].name} takes the Lantern`,
    640, 168, { font: '700 58px Georgia, serif', color: youWon ? '#ffe9b8' : INK });
  ctx.restore();
  text(ctx, youWon
    ? 'Ten rounds of exact bids — the table is yours.'
    : `You finished ${['1st', '2nd', '3rd', '4th'][table.findIndex((s) => s.player === 0)]}. One trick too many, somewhere.`,
    640, 212, { font: 'italic 21px Georgia, serif', color: DIM });
  const panelW = 860, panelH = 392;
  const x = 640 - panelW / 2, y = 246;
  rr(ctx, x, y, panelW, panelH, 20);
  ctx.fillStyle = 'rgba(9,18,26,0.97)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  table.forEach((row, i) => {
    const ry = y + 52 + i * 56;
    if (row.player === 0) {
      rr(ctx, x + 30, ry - 25, panelW - 60, 50, 10);
      ctx.fillStyle = 'rgba(232,179,75,0.16)';
      ctx.fill();
    }
    text(ctx, `${i + 1}.`, x + 70, ry, { font: '700 26px Georgia, serif', color: DIM });
    ctx.beginPath();
    ctx.arc(x + 122, ry, 20, 0, Math.PI * 2);
    ctx.fillStyle = SEAT_COLORS[row.player];
    ctx.fill();
    text(ctx, row.name[0], x + 122, ry + 1, { font: '700 21px Georgia, serif', color: '#14100a' });
    text(ctx, row.name, x + 156, ry, { font: '700 26px Georgia, serif', align: 'left' });
    text(ctx, PLAYER_TAGS[row.player], x + 300, ry, { font: 'italic 16px Georgia, serif', color: DIM, align: 'left' });
    text(ctx, `${row.score} pts`, x + panelW - 60, ry, { font: '700 30px system-ui, sans-serif', color: GOLD, align: 'right' });
  });
  // Per-round history: one column per round, delta per player.
  const histY = y + 292;
  text(ctx, 'Round by round', x + 60, histY - 26, { font: '700 15px system-ui, sans-serif', color: DIM, align: 'left' });
  const colW = (panelW - 220) / 10;
  state.history.forEach((h, i) => {
    text(ctx, String(i + 1), x + 190 + i * colW + colW / 2, histY - 26, { font: '700 13px system-ui, sans-serif', color: DIM });
  });
  [0, 1, 2, 3].forEach((p, row) => {
    const ry = histY + row * 24;
    text(ctx, PLAYER_NAMES[p], x + 60, ry, { font: '700 14px system-ui, sans-serif', color: SEAT_COLORS[p], align: 'left' });
    state.history.forEach((h, i) => {
      const d = h.delta[p];
      text(ctx, d >= 0 ? `+${d}` : String(d), x + 190 + i * colW + colW / 2, ry, {
        font: '14px system-ui, sans-serif', color: h.taken[p] === h.bids[p] ? '#7ee2a0' : '#ff9a8f',
      });
    });
  });
  button(ctx, regions, 640 - 170, y + panelH + 28, 340, 64, '↻  Play again', 'again');
}

function drawHelp(ctx, regions) {
  ctx.fillStyle = 'rgba(5,11,17,0.72)';
  ctx.fillRect(0, 0, W, H);
  const panelW = 760, panelH = 560;
  const x = 640 - panelW / 2, y = 168;
  rr(ctx, x, y, panelW, panelH, 20);
  ctx.fillStyle = 'rgba(9,18,26,0.98)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  text(ctx, 'How to play', 640, y + 48, { font: '700 38px Georgia, serif', color: '#ffe9b8' });
  const lines = [
    'Ten rounds: 8, 7, 6, 5, 4, 3, 2, 1, 4, then 8 tricks.',
    'Each round a face-up Lantern card names the trump suit.',
    'Bid exactly how many tricks you will take. One too many busts you,',
    'and so does one too few. The dealer bids last and is hooked:',
    'their bid may not make the bids total the tricks available.',
    '',
    'Follow the led suit if you can; otherwise trump or discard.',
    'Highest trump, else highest of the led suit, takes the trick',
    'and leads the next. Taking a trick that contains a card of the',
    'Lantern’s rank (gold dot) earns a +3 bonus, win or bust.',
    '',
    'Exact bid scores 10 + bid · exact nil scores 15 · a miss scores',
    '−|bid − taken|. Highest total after ten rounds wins the Lantern.',
    '',
    'Keys: ← → choose a card, Enter plays it, 1–8 plays directly,',
    'B focuses the bid buttons. The AI never sees your cards — it',
    'counts played cards, infers voids, and simulates sampled deals.',
  ];
  lines.forEach((line, i) =>
    text(ctx, line, 640, y + 104 + i * 27, { font: '19px system-ui, sans-serif', color: INK }));
  button(ctx, regions, 640 - 130, y + panelH - 78, 260, 54, 'Back to the table', 'closeHelp');
}

export function drawScene(ctx, state, view) {
  const regions = [];
  drawBackground(ctx, view);
  drawOpponentHand(ctx, state, 1);
  drawOpponentHand(ctx, state, 2);
  drawOpponentHand(ctx, state, 3);
  drawLantern(ctx, state);
  drawTrick(ctx, state, view);
  for (let p = 1; p < 4; p++) drawSeat(ctx, state, view, p);
  drawSeat(ctx, state, view, 0);
  drawHumanHand(ctx, state, view, regions);
  drawTopBar(ctx, state, view, regions);
  if (view.anim) {
    const t = Math.min(1, (view.now - view.anim.t0) / view.anim.dur);
    const ease = 1 - (1 - t) * (1 - t);
    const x = view.anim.fromX + (view.anim.toX - view.anim.fromX) * ease;
    const y = view.anim.fromY + (view.anim.toY - view.anim.fromY) * ease;
    drawCard(ctx, view.anim.card, x - 47, y - 66, 94, 132, { glow: true, rotate: (1 - ease) * 0.12 });
  }
  if (view.screen === 'title') drawTitle(ctx, state, view, regions);
  else if (view.screen === 'roundEnd' || (view.screen === 'game' && state.phase === 'roundEnd')) drawRoundEnd(ctx, state, regions);
  else if (view.screen === 'gameOver') drawGameOver(ctx, state, regions);
  else if (state.phase === 'bid' && state.turn === 0) drawBidPanel(ctx, state, view, regions);
  if (view.help) drawHelp(ctx, regions);
  // Status line for assistive tech is handled in main.js via the DOM.
  void cardName;
  return regions;
}
