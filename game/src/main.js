// Lantern Tide — an original dusk fishing game.
//
// You fish from a lantern-lit pier as the sun goes down. Hold to charge a
// cast, release to throw; small bobber dips are nibbles, the dive is the
// bite — strike at once, then hold to reel while the fish runs and leaps,
// easing off before the tension meter hits the red SNAP zone. Every catch
// is counted in the log, and the pier shop prices what the day was worth.
//
// Mouse + keyboard, no network, no assets: the lake, pier, fisher and all
// eight species are drawn on canvas in this file, and the sound is
// synthesized in audio.js. A `?seed=` parameter makes the random lake
// deterministic; `?shot=cover|cast|reel|shop` stages a real game state
// for screenshots (the same code paths a player reaches, set up directly).

import { sound } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');

// ---------------------------------------------------------------- random
// Mulberry32: tiny seeded PRNG so a seed always fishes the same lake.
let rngState = (Number(params.get('seed')) || 20261213) >>> 0;
function rand() {
  rngState = (rngState + 0x6d2b79f5) >>> 0;
  let t = rngState;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a, b) => a + rand() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------------------------------------------------------- species
// rarity: 0 common, 1 uncommon, 2 rare, 3 legendary. fight scales the
// reeling game; weight is kg; price is coins per kilo, rounded at catch.
const SPECIES = [
  { id: 'minnow', name: 'Ember Minnow', rarity: 0, weight: [0.1, 0.5], price: 14,
    fight: 0.5, body: '#e8873a', belly: '#f7c873', mark: '#b34a1e', pattern: 'stripe', len: 0.55 },
  { id: 'perch', name: 'Lantern Perch', rarity: 0, weight: [0.3, 1.1], price: 16,
    fight: 0.8, body: '#d9a441', belly: '#f2dd9a', mark: '#7a4d16', pattern: 'bars', len: 0.8 },
  { id: 'dace', name: 'Dusk Dace', rarity: 0, weight: [0.2, 0.8], price: 15,
    fight: 0.7, body: '#7d9bb3', belly: '#d7e6ee', mark: '#3c5a73', pattern: 'stripe', len: 0.7 },
  { id: 'catfish', name: 'Mudwhisker', rarity: 1, weight: [0.8, 2.6], price: 18,
    fight: 1.2, body: '#5d6b57', belly: '#a8b39a', mark: '#333d2e', pattern: 'spots', len: 1.15 },
  { id: 'trout', name: 'Amber Trout', rarity: 1, weight: [0.5, 1.8], price: 24,
    fight: 1.3, body: '#c96f4a', belly: '#f0c9a0', mark: '#6e2f1a', pattern: 'spots', len: 1.0 },
  { id: 'pike', name: 'Reed Pike', rarity: 2, weight: [1.2, 3.8], price: 30,
    fight: 1.7, body: '#4e7d5a', belly: '#cfe0b8', mark: '#24402e', pattern: 'bars', len: 1.5 },
  { id: 'koi', name: 'Paper Koi', rarity: 2, weight: [0.6, 2.0], price: 46,
    fight: 1.4, body: '#f2ede2', belly: '#ffffff', mark: '#c63d2a', pattern: 'patch', len: 1.05 },
  { id: 'eel', name: 'Moonveil Eel', rarity: 3, weight: [1.5, 4.5], price: 70,
    fight: 2.2, body: '#8fa3c7', belly: '#dfe8f7', mark: '#46598a', pattern: 'glow', len: 1.9 },
];
const RARITY_LABEL = ['common', 'uncommon', 'rare', 'legendary'];

const BAITS = [
  { name: 'Garden Worm', cost: 0, lure: 0, note: 'free, honest' },
  { name: 'River Shrimp', cost: 6, lure: 1, note: 'draws rarer fish' },
  { name: 'Glow Lure', cost: 14, lure: 2, note: 'for deep-water legends' },
];

const UPGRADES = [
  { id: 'rod', name: 'Willow Rod', key: 'Q', base: 40, note: 'reel in faster' },
  { id: 'line', name: 'Braided Line', key: 'W', base: 35, note: 'tension climbs slower' },
  { id: 'lantern', name: 'Bright Lantern', key: 'E', base: 30, note: 'bites come sooner' },
];

// ---------------------------------------------------------------- state
const DAY_SECONDS = 240; // about four minutes of dusk per day
const S = {
  mode: 'aim', // aim | charging | flying | waiting | bite | reeling | caught | dayend
  time: 0,
  day: 1,
  dayLeft: DAY_SECONDS,
  coins: 24,
  bait: 0,
  upgrades: { rod: 0, line: 0, lantern: 0 },
  basket: [], // {species, kg, value}
  log: {}, // species id -> {count, best}
  todayCaught: 0,
  todayValue: 0,
  aimX: 0, // fraction of width
  charge: 0,
  chargeDir: 1,
  held: false,
  cast: null, // {fromX, fromY, toX, toY, t, dur}
  bobber: null, // {x, y, dip}
  wait: null, // {biteAt, nibbleAt, nibbling}
  fish: null, // hooked fish {species, kg, value, dist, tension, run, runAt, leap, x, y}
  lastCatch: null,
  message: '',
  messageAt: -10,
  panel: null, // 'log' | 'shop' | null
  particles: [],
  ripples: [],
  shadows: [], // ambient fish silhouettes under the surface
  clickZones: [],
  reelClickAt: 0,
  creakAt: 0,
};
for (const sp of SPECIES) S.log[sp.id] = { count: 0, best: 0 };

let W = 1280;
let H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();
S.aimX = 0.72;

// Layout anchors, all derived from the live canvas size.
const horizonY = () => H * 0.52;
const pierY = () => H * 0.70;
const pierEndX = () => W * 0.335;
const fisherX = () => W * 0.235;
const waterYAt = (x) => horizonY() + (H - horizonY()) * (0.30 + 0.34 * clamp(x / W, 0, 1));

function say(text) {
  S.message = text;
  S.messageAt = S.time;
  statusEl.textContent = text;
}
function setStatus(text) { statusEl.textContent = text; }

// Ambient silhouettes drifting under the surface, purely for life.
for (let i = 0; i < 7; i++) {
  S.shadows.push({
    x: rr(0.38, 0.98), y: rr(0.60, 0.90), dir: rand() < 0.5 ? -1 : 1,
    speed: rr(0.008, 0.02), size: rr(26, 54), phase: rr(0, 6.28),
  });
}

// ---------------------------------------------------------------- input
function press() {
  sound.unlock();
  if (S.held) return;
  S.held = true;
  if (S.panel) return;
  if (S.mode === 'aim') {
    S.mode = 'charging';
    S.charge = 0;
    S.chargeDir = 1;
    setStatus('Charging the cast. Release to throw.');
  } else if (S.mode === 'waiting') {
    spook('Too soon — the nibble was only a taste. The fish spooks.');
  } else if (S.mode === 'bite') {
    strike();
  } else if (S.mode === 'caught') {
    S.mode = 'aim';
    setStatus('Ready. Hold to charge a cast.');
  }
}
function release() {
  if (!S.held) return;
  S.held = false;
  if (S.mode === 'charging') throwCast();
}

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  const zone = S.clickZones.find((z) =>
    e.clientX >= z.x && e.clientX <= z.x + z.w && e.clientY >= z.y && e.clientY <= z.y + z.h);
  if (zone) { zone.action(); return; }
  if (S.mode === 'aim' || S.mode === 'charging') S.aimX = clamp(e.clientX / W, 0.36, 0.98);
  press();
});
canvas.addEventListener('pointermove', (e) => {
  if (S.mode === 'aim' || S.mode === 'charging') S.aimX = clamp(e.clientX / W, 0.36, 0.98);
});
window.addEventListener('pointerup', release);

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === ' ' || k === 'enter') { e.preventDefault(); press(); return; }
  if (k === 'a' || k === 'arrowleft') S.aimX = clamp(S.aimX - 0.04, 0.36, 0.98);
  if (k === 'd' || k === 'arrowright') S.aimX = clamp(S.aimX + 0.04, 0.36, 0.98);
  if (k === '1' || k === '2' || k === '3') selectBait(Number(k) - 1);
  if (k === 'l') togglePanel('log');
  if (k === 'b') togglePanel('shop');
  if (k === 'escape') S.panel = null;
  if (S.panel === 'shop') {
    if (k === 's') sellBasket();
    const up = UPGRADES.find((u) => u.key.toLowerCase() === k);
    if (up) buyUpgrade(up);
  }
  if (k === 'n' && S.mode === 'dayend') nextDay();
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ' || e.key === 'Enter') release();
});

function togglePanel(name) {
  if (S.mode === 'reeling' || S.mode === 'bite' || S.mode === 'flying') return;
  S.panel = S.panel === name ? null : name;
  sound.unlock();
}
function selectBait(i) {
  if (S.panel === 'shop') return;
  S.bait = i;
  say(`${BAITS[i].name} on the hook${BAITS[i].cost ? ` (${BAITS[i].cost}c a cast)` : ''}.`);
}

// ---------------------------------------------------------------- gameplay
function rodTip() {
  const bend = S.mode === 'reeling' && S.fish ? S.fish.tension * 26
    : S.mode === 'charging' ? S.charge * 14 : 0;
  return { x: fisherX() + W * 0.105, y: pierY() - H * 0.30 + bend };
}

function throwCast() {
  const bait = BAITS[S.bait];
  if (S.coins < bait.cost) {
    say(`Not enough coins for ${bait.name} — back to the Garden Worm.`);
    S.bait = 0;
    S.mode = 'aim';
    sound.denied();
    return;
  }
  S.coins -= bait.cost;
  const tip = rodTip();
  const aimPx = S.aimX * W;
  const toX = clamp(fisherX() + (aimPx - fisherX()) * (0.35 + 0.65 * S.charge),
    pierEndX() + 50, W - 36);
  S.cast = { fromX: tip.x, fromY: tip.y, toX, toY: waterYAt(toX), t: 0, dur: 0.72 };
  S.mode = 'flying';
  sound.cast();
  setStatus('Cast away. Watch the bobber.');
}

function landCast() {
  const { toX, toY } = S.cast;
  S.cast = null;
  S.bobber = { x: toX, y: toY, dip: 0 };
  S.mode = 'waiting';
  const lantern = S.upgrades.lantern;
  const biteIn = Math.max(1.6, rr(3.2, 7.5) - BAITS[S.bait].lure * 0.7 - lantern * 0.55);
  S.wait = { biteAt: S.time + biteIn, nibbleAt: S.time + rr(0.9, 2.0), nibbling: 0 };
  splash(toX, toY, 10);
  ripple(toX, toY, 46);
  sound.plop();
  setStatus('Bobber down. Small dips are nibbles — strike only when it dives.');
}

function spook(text) {
  S.mode = 'aim';
  S.bobber = null;
  S.wait = null;
  say(text);
  sound.escape();
}

function pickSpecies() {
  // Farther casts, better bait and a brighter lantern all tilt the lake
  // toward rarer fish; commons never fully leave the table.
  const depth = S.bobber ? clamp((S.bobber.x - pierEndX()) / (W - pierEndX()), 0, 1) : 0;
  const lure = BAITS[S.bait].lure + S.upgrades.lantern * 0.4 + depth * 0.8;
  const weights = SPECIES.map((sp) => {
    const base = [34, 30, 26, 13, 11, 5.5, 4.5, 1.6][SPECIES.indexOf(sp)];
    return base * Math.pow(1 + lure * 0.85, sp.rarity);
  });
  let roll = rand() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < SPECIES.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return SPECIES[i];
  }
  return SPECIES[0];
}

function strike() {
  const sp = pickSpecies();
  const kg = Math.round(rr(sp.weight[0], sp.weight[1]) * 10) / 10;
  const value = Math.max(2, Math.round(sp.price * kg));
  const startDist = 52 + clamp((S.bobber.x - pierEndX()) / (W - pierEndX()), 0, 1) * 34;
  S.fish = {
    species: sp, kg, value,
    dist: startDist, tension: 0.25,
    run: 0, runAt: S.time + rr(0.7, 1.6),
    leap: 0, x: S.bobber.x, y: S.bobber.y,
  };
  S.mode = 'reeling';
  S.wait = null;
  splash(S.bobber.x, S.bobber.y, 18);
  sound.strike();
  sound.splash();
  say('Hooked! Hold to reel — ease off when it runs.');
}

function landFish() {
  const f = S.fish;
  S.basket.push({ species: f.species, kg: f.kg, value: f.value });
  const entry = S.log[f.species.id];
  entry.count += 1;
  entry.best = Math.max(entry.best, f.kg);
  S.todayCaught += 1;
  S.todayValue += f.value;
  S.lastCatch = { species: f.species, kg: f.kg, value: f.value, count: entry.count };
  S.fish = null;
  S.bobber = null;
  S.mode = 'caught';
  splash(pierEndX() + 26, waterYAt(pierEndX() + 26), 22);
  sound.caught(f.species.rarity);
  say(`Caught a ${f.species.name} — ${f.kg.toFixed(1)} kg, worth ${f.value}c. ` +
    `That is catch #${S.todayCaught} today.`);
}

function loseFish(kind) {
  const name = S.fish ? S.fish.species.name : 'fish';
  S.fish = null;
  S.bobber = null;
  S.mode = 'aim';
  if (kind === 'snap') {
    say(`SNAP — the line breaks and the ${name} is gone. Ease off in the red.`);
    sound.snap();
  } else {
    say(`The ${name} shakes free in deep water. Keep some pressure on.`);
    sound.escape();
  }
}

function basketValue() { return S.basket.reduce((a, f) => a + f.value, 0); }

function sellBasket() {
  if (S.basket.length === 0) { say('The basket is empty — nothing to sell.'); sound.denied(); return; }
  const total = basketValue();
  S.coins += total;
  say(`Sold ${S.basket.length} fish for ${total}c. The day was worth ${S.todayValue}c so far.`);
  S.basket = [];
  sound.coin();
}

function upgradeCost(up) { return up.base * (S.upgrades[up.id] + 1); }

function buyUpgrade(up) {
  const level = S.upgrades[up.id];
  if (level >= 3) { say(`${up.name} is already at its best.`); sound.denied(); return; }
  const cost = upgradeCost(up);
  if (S.coins < cost) { say(`${up.name} costs ${cost}c — the basket needs more fish.`); sound.denied(); return; }
  S.coins -= cost;
  S.upgrades[up.id] += 1;
  say(`${up.name} improved to level ${S.upgrades[up.id]}.`);
  sound.coin();
}

function nextDay() {
  S.day += 1;
  S.dayLeft = DAY_SECONDS;
  S.todayCaught = 0;
  S.todayValue = 0;
  S.mode = 'aim';
  S.panel = null;
  say(`Day ${S.day} on Lantern Lake. Coins, upgrades and the log carry over.`);
}

// ---------------------------------------------------------------- effects
function splash(x, y, n) {
  for (let i = 0; i < n; i++) {
    S.particles.push({
      x, y, vx: rr(-70, 70), vy: rr(-190, -40),
      life: rr(0.35, 0.8), age: 0, r: rr(1.2, 3.2),
    });
  }
}
function ripple(x, y, maxR) {
  S.ripples.push({ x, y, r: 4, maxR, age: 0 });
}

// ---------------------------------------------------------------- update
function update(dt) {
  S.time += dt;
  for (const sh of S.shadows) {
    sh.x += sh.dir * sh.speed * dt;
    if (sh.x < 0.36) { sh.x = 0.36; sh.dir = 1; }
    if (sh.x > 0.99) { sh.x = 0.99; sh.dir = -1; }
  }
  S.particles = S.particles.filter((p) => {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 520 * dt;
    return p.age < p.life;
  });
  S.ripples = S.ripples.filter((r) => {
    r.age += dt;
    r.r += 42 * dt;
    return r.r < r.maxR;
  });

  if (SHOT) return; // staged screenshot states hold still, water aside
  if (S.panel) return;

  if (S.mode !== 'dayend') {
    S.dayLeft -= dt;
    if (S.dayLeft <= 0) {
      S.dayLeft = 0;
      S.mode = 'dayend';
      S.fish = null;
      S.bobber = null;
      sound.dayEnd();
      say(`The lanterns dim. Day ${S.day}: ${S.todayCaught} fish, worth ${S.todayValue}c.`);
      return;
    }
  }

  if (S.mode === 'charging') {
    S.charge += S.chargeDir * dt / 1.15;
    if (S.charge >= 1) { S.charge = 1; S.chargeDir = -1; }
    if (S.charge <= 0) { S.charge = 0; S.chargeDir = 1; }
  } else if (S.mode === 'flying' && S.cast) {
    S.cast.t += dt / S.cast.dur;
    if (S.cast.t >= 1) landCast();
  } else if (S.mode === 'waiting' && S.wait) {
    if (S.time >= S.wait.biteAt) {
      S.mode = 'bite';
      S.wait.biteEnds = S.time + 0.95;
      splash(S.bobber.x, S.bobber.y, 12);
      ripple(S.bobber.x, S.bobber.y, 60);
      sound.bite();
      say('It dives — STRIKE! Press SPACE or click now.');
    } else if (S.time >= S.wait.nibbleAt) {
      S.wait.nibbling = 0.28;
      S.wait.nibbleAt = S.time + rr(1.1, 2.4);
      ripple(S.bobber.x, S.bobber.y, 30);
      sound.nibble();
    }
    if (S.wait.nibbling > 0) S.wait.nibbling -= dt;
  } else if (S.mode === 'bite' && S.wait) {
    if (S.time >= S.wait.biteEnds) spook('Too late — the fish spits the hook and is gone.');
  } else if (S.mode === 'reeling' && S.fish) {
    updateReeling(dt);
  }
}

function updateReeling(dt) {
  const f = S.fish;
  const fight = f.species.fight;
  // The fish alternates between cruising and running; runs are when the
  // tension meter earns its red zone.
  if (f.run > 0) {
    f.run -= dt;
    f.dist += (7 + fight * 5) * dt;
    if (S.held) f.tension += dt * (0.55 + fight * 0.38) / (1 + S.upgrades.line * 0.35);
    if (rand() < dt * 0.9) { f.leap = 0.55; splash(f.x, f.y, 14); sound.splash(); }
  } else if (S.time >= f.runAt) {
    f.run = rr(0.8, 1.7);
    f.runAt = S.time + f.run + rr(1.0, 2.2);
    say('It runs — ease off the reel!');
  }
  if (S.held) {
    f.dist -= (15 + S.upgrades.rod * 3.5) * dt;
    f.tension += dt * (0.34 + fight * 0.16) / (1 + S.upgrades.line * 0.35);
    if (S.time - S.reelClickAt > 0.09) { S.reelClickAt = S.time; sound.reelClick(); }
  } else {
    f.tension -= dt * 0.85;
    f.dist += dt * 1.6; // slack line lets it drift back out
  }
  if (f.tension > 0.72 && S.time - S.creakAt > 0.4) { S.creakAt = S.time; sound.creak(); }
  f.tension = clamp(f.tension, 0, 1.05);
  if (f.leap > 0) f.leap -= dt;
  // Fish position rides the line between the pier and deep water.
  const t = clamp(f.dist / 100, 0, 1);
  f.x = lerp(pierEndX() + 30, W - 70, t);
  f.y = waterYAt(f.x) + 14;
  if (rand() < dt * 2.2) ripple(f.x, f.y - 8, 38);
  if (f.tension >= 1) loseFish('snap');
  else if (f.dist >= 112) loseFish('escape');
  else if (f.dist <= 6) landFish();
}

// ---------------------------------------------------------------- drawing
function mixColor(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(lerp(v, pb[i], t))).join(',')})`;
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function text(str, x, y, { size = 16, color = '#f4ead2', align = 'left', weight = 600 } = {}) {
  ctx.font = `${weight} ${size}px Georgia, 'Times New Roman', serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}
const duskT = () => clamp(1 - S.dayLeft / DAY_SECONDS, 0, 1); // 0 sunset -> 1 night

function drawSky() {
  const t = duskT();
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY());
  sky.addColorStop(0, mixColor('#2e4a7a', '#0a1226', t));
  sky.addColorStop(0.55, mixColor('#c96a4e', '#26355e', t));
  sky.addColorStop(1, mixColor('#f2a65a', '#4a3a5e', t));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizonY() + 1);

  // Stars fade in as the light goes.
  if (t > 0.25) {
    ctx.fillStyle = `rgba(255,250,230,${(t - 0.25) * 0.9})`;
    for (let i = 0; i < 90; i++) {
      const sx = ((i * 173) % 1000) / 1000 * W;
      const sy = ((i * 97) % 1000) / 1000 * horizonY() * 0.75;
      const tw = 0.6 + 0.4 * Math.sin(S.time * 2 + i);
      ctx.globalAlpha = tw;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  // Sun sinking toward the water; moon rising opposite.
  const sunX = W * 0.68;
  const sunY = lerp(horizonY() * 0.42, horizonY() + 26, t);
  const glow = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
  glow.addColorStop(0, `rgba(255,190,110,${0.75 - t * 0.5})`);
  glow.addColorStop(1, 'rgba(255,150,80,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = mixColor('#ffd98a', '#e07a4a', t);
  ctx.beginPath();
  ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
  ctx.fill();

  const moonX = W * 0.88;
  const moonY = lerp(horizonY() * 0.30, horizonY() * 0.16, t);
  ctx.fillStyle = `rgba(240,244,255,${0.35 + t * 0.6})`;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mixColor('#c96a4e', '#16224a', t);
  ctx.beginPath();
  ctx.arc(moonX + 8, moonY - 4, 14, 0, Math.PI * 2);
  ctx.fill();

  // Slow clouds, lit from below.
  ctx.fillStyle = mixColor('rgba(90,60,90,0.55)', 'rgba(20,26,52,0.7)', t);
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 0.19 + 0.06 + S.time * 0.0022 * (i % 3 + 1)) % 1.15) * W - W * 0.07;
    const cy = horizonY() * (0.16 + (i % 3) * 0.14);
    const s = 46 + (i % 4) * 22;
    for (const [ox, oy, r] of [[0, 0, 1], [-0.8, 0.18, 0.7], [0.85, 0.15, 0.75], [0.2, -0.32, 0.62]]) {
      ctx.beginPath();
      ctx.ellipse(cx + ox * s, cy + oy * s * 0.4, s * r, s * r * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Two ridge lines and a far lighthouse on the right point.
  ridge(horizonY(), 0.16, mixColor('#5a4468', '#141c38', t), 11);
  ridge(horizonY(), 0.09, mixColor('#3c3050', '#0d152c', t), 29);
  const lx = W * 0.965;
  const ly = horizonY() - 6;
  ctx.fillStyle = mixColor('#2c2438', '#0a1122', t);
  ctx.fillRect(lx - 5, ly - 52, 10, 52);
  ctx.fillRect(lx - 8, ly - 60, 16, 9);
  const beam = 0.25 + 0.2 * Math.sin(S.time * 0.7);
  const beamGrad = ctx.createLinearGradient(lx, ly - 56, lx - W * 0.22, ly - 20);
  beamGrad.addColorStop(0, `rgba(255,230,160,${beam})`);
  beamGrad.addColorStop(1, 'rgba(255,230,160,0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(lx, ly - 58);
  ctx.lineTo(lx - W * 0.22, ly - 34);
  ctx.lineTo(lx - W * 0.22, ly + 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath();
  ctx.arc(lx, ly - 55, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Birds heading home.
  ctx.strokeStyle = `rgba(30,24,44,${0.8 - t * 0.4})`;
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const bx = ((S.time * 14 + i * 90) % (W + 160)) - 80;
    const by = horizonY() * 0.24 + Math.sin(S.time * 1.4 + i * 1.7) * 9 + i * 7;
    const flap = Math.sin(S.time * 7 + i * 2.1) * 4;
    ctx.beginPath();
    ctx.moveTo(bx - 9, by + flap);
    ctx.quadraticCurveTo(bx - 3, by - 3, bx, by);
    ctx.quadraticCurveTo(bx + 3, by - 3, bx + 9, by + flap);
    ctx.stroke();
  }
}
function ridge(baseY, heightFrac, color, seed) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, baseY);
  for (let x = 0; x <= W; x += 24) {
    const y = baseY - H * heightFrac *
      (0.45 + 0.35 * Math.sin(x * 0.004 + seed) + 0.2 * Math.sin(x * 0.011 + seed * 2));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, baseY);
  ctx.closePath();
  ctx.fill();
}

function drawWater() {
  const t = duskT();
  const water = ctx.createLinearGradient(0, horizonY(), 0, H);
  water.addColorStop(0, mixColor('#7a5570', '#1c2a4e', t));
  water.addColorStop(0.25, mixColor('#3d5a7d', '#12203e', t));
  water.addColorStop(1, mixColor('#16283f', '#060d1e', t));
  ctx.fillStyle = water;
  ctx.fillRect(0, horizonY(), W, H - horizonY());

  // Sun path shimmering on the surface.
  const sunX = W * 0.68;
  for (let i = 0; i < 46; i++) {
    const fy = horizonY() + 6 + (i / 46) * (H - horizonY() - 16);
    const spread = 14 + (fy - horizonY()) * 0.22;
    const wob = Math.sin(S.time * 1.8 + i * 1.63) * spread * 0.5;
    const len = (10 + (i % 5) * 7) * (0.6 + (fy - horizonY()) / (H - horizonY()));
    ctx.strokeStyle = `rgba(255,${170 - Math.round(t * 60)},90,${(0.34 - t * 0.2) * (1 - i / 60)})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sunX + wob - len / 2, fy);
    ctx.lineTo(sunX + wob + len / 2, fy);
    ctx.stroke();
  }
  // General wave glints.
  ctx.strokeStyle = 'rgba(190,215,240,0.13)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 34; i++) {
    const gx = ((i * 271) % 1000) / 1000 * W + Math.sin(S.time * 0.9 + i) * 8;
    const gy = horizonY() + 12 + ((i * 137) % 1000) / 1000 * (H - horizonY() - 30);
    const len = 16 + (i % 4) * 10;
    ctx.beginPath();
    ctx.moveTo(gx - len / 2, gy);
    ctx.lineTo(gx + len / 2, gy);
    ctx.stroke();
  }

  // Ambient fish shadows cruising below.
  for (const sh of S.shadows) {
    const x = sh.x * W;
    const y = sh.y * H + Math.sin(S.time * 1.3 + sh.phase) * 4;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sh.dir, 1);
    ctx.fillStyle = 'rgba(8,18,34,0.42)';
    fishSilhouette(sh.size, Math.sin(S.time * 5 + sh.phase) * 0.16);
    ctx.restore();
  }

  // Ripples and splash particles sit on the surface.
  for (const r of S.ripples) {
    ctx.strokeStyle = `rgba(220,238,255,${0.5 * (1 - r.r / r.maxR)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(r.x, r.y, r.r, r.r * 0.30, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(230,244,255,0.9)';
  for (const p of S.particles) {
    ctx.globalAlpha = 1 - p.age / p.life;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function fishSilhouette(size, wag) {
  const L = size;
  ctx.beginPath();
  ctx.moveTo(L * 0.5, 0);
  ctx.quadraticCurveTo(L * 0.1, -L * 0.26, -L * 0.34, -L * 0.05);
  ctx.lineTo(-L * 0.58, -L * 0.24 + wag * L * 0.2);
  ctx.lineTo(-L * 0.5, 0);
  ctx.lineTo(-L * 0.58, L * 0.24 + wag * L * 0.2);
  ctx.lineTo(-L * 0.34, L * 0.05);
  ctx.quadraticCurveTo(L * 0.1, L * 0.26, L * 0.5, 0);
  ctx.fill();
}

// A full species portrait: body, belly, markings, fins, eye. angle in
// radians, dir = 1 faces right, -1 faces left.
function drawFish(sp, x, y, size, angle, dir = 1) {
  const L = size * sp.len;
  const wag = Math.sin(S.time * 9 + x * 0.05) * 0.14;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(dir, 1);
  if (sp.pattern === 'glow') {
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, L * 0.9);
    g.addColorStop(0, 'rgba(160,190,255,0.5)');
    g.addColorStop(1, 'rgba(160,190,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-L, -L * 0.7, L * 2, L * 1.4);
  }
  // Tail fin.
  ctx.fillStyle = sp.mark;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(-L * 0.36, 0);
  ctx.lineTo(-L * 0.62, -L * 0.26 + wag * L * 0.35);
  ctx.quadraticCurveTo(-L * 0.52, 0, -L * 0.62, L * 0.26 + wag * L * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
  // Body.
  const bodyGrad = ctx.createLinearGradient(0, -L * 0.28, 0, L * 0.28);
  bodyGrad.addColorStop(0, sp.body);
  bodyGrad.addColorStop(0.62, sp.body);
  bodyGrad.addColorStop(1, sp.belly);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(L * 0.52, 0);
  ctx.quadraticCurveTo(L * 0.28, -L * 0.30, -L * 0.05, -L * 0.27);
  ctx.quadraticCurveTo(-L * 0.34, -L * 0.16, -L * 0.40, 0);
  ctx.quadraticCurveTo(-L * 0.34, L * 0.16, -L * 0.05, L * 0.27);
  ctx.quadraticCurveTo(L * 0.28, L * 0.30, L * 0.52, 0);
  ctx.fill();
  // Markings, clipped to the body.
  ctx.save();
  ctx.clip();
  ctx.fillStyle = sp.mark;
  if (sp.pattern === 'stripe') {
    ctx.globalAlpha = 0.75;
    ctx.fillRect(-L * 0.42, -L * 0.045, L * 0.95, L * 0.09);
  } else if (sp.pattern === 'bars') {
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < 4; i++) ctx.fillRect(-L * 0.28 + i * L * 0.19, -L * 0.3, L * 0.075, L * 0.6);
  } else if (sp.pattern === 'spots') {
    ctx.globalAlpha = 0.6;
    for (let i = 0; i < 9; i++) {
      const sx = -L * 0.32 + ((i * 37) % 70) / 100 * L;
      const sy = -L * 0.18 + ((i * 53) % 36) / 100 * L;
      ctx.beginPath();
      ctx.arc(sx, sy, L * 0.035, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'patch') {
    ctx.globalAlpha = 0.9;
    for (const [px, py, pr] of [[0.18, -0.12, 0.16], [-0.14, 0.10, 0.13], [0.38, 0.08, 0.09]]) {
      ctx.beginPath();
      ctx.ellipse(px * L, py * L, pr * L, pr * L * 0.7, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (sp.pattern === 'glow') {
    ctx.fillStyle = '#cfe0ff';
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.arc(-L * 0.3 + i * L * 0.13, Math.sin(i * 1.4) * L * 0.08, L * 0.028, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  // Dorsal + pectoral fins.
  ctx.fillStyle = sp.mark;
  ctx.globalAlpha = 0.8;
  ctx.beginPath();
  ctx.moveTo(-L * 0.05, -L * 0.26);
  ctx.quadraticCurveTo(L * 0.10, -L * 0.44, L * 0.24, -L * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(L * 0.16, L * 0.16, L * 0.11, L * 0.05, 0.7 + wag, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  // Gill curve, mouth, eye.
  ctx.strokeStyle = 'rgba(20,20,30,0.35)';
  ctx.lineWidth = Math.max(1.2, L * 0.02);
  ctx.beginPath();
  ctx.arc(L * 0.30, 0, L * 0.17, -1.1, 1.1);
  ctx.stroke();
  ctx.fillStyle = '#10141f';
  ctx.beginPath();
  ctx.arc(L * 0.38, -L * 0.07, Math.max(2, L * 0.045), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath();
  ctx.arc(L * 0.395, -L * 0.085, Math.max(0.8, L * 0.016), 0, Math.PI * 2);
  ctx.fill();
  if (sp.id === 'catfish') { // whiskers
    ctx.strokeStyle = 'rgba(240,240,220,0.8)';
    ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(L * 0.5, L * 0.03 * s);
      ctx.quadraticCurveTo(L * 0.68, L * 0.10 * s, L * 0.8, L * 0.04 * s);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawPier() {
  const y = pierY();
  const endX = pierEndX();
  // Posts going into the water, with lantern reflections.
  for (let x = 26; x < endX; x += 74) {
    ctx.fillStyle = '#241a20';
    ctx.fillRect(x, y, 12, H - y);
    ctx.fillStyle = 'rgba(255,190,110,0.10)';
    ctx.fillRect(x - 3, y + 26 + Math.sin(S.time * 2 + x) * 3, 18, 3);
  }
  // Deck planks.
  ctx.fillStyle = '#4a3428';
  ctx.fillRect(0, y - 12, endX, 14);
  ctx.fillStyle = '#5d4232';
  for (let x = 0; x < endX; x += 34) ctx.fillRect(x, y - 12, 30, 4);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(0, y + 2, endX, 5);

  // Lantern posts: the pier's namesake light, brighter as night falls.
  const t = duskT();
  for (const fx of [0.045, 0.16, 0.315]) {
    const x = W * fx;
    const topY = y - H * 0.21;
    ctx.fillStyle = '#1d141c';
    ctx.fillRect(x - 3, topY, 6, y - topY);
    ctx.fillRect(x - 3, topY, 26, 5);
    const lx = x + 20;
    const ly = topY + 16;
    const flicker = 0.9 + 0.1 * Math.sin(S.time * 11 + fx * 40);
    const glowR = (86 + S.upgrades.lantern * 16) * flicker;
    const g = ctx.createRadialGradient(lx, ly, 2, lx, ly, glowR);
    g.addColorStop(0, `rgba(255,205,120,${0.55 + t * 0.3})`);
    g.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(lx - glowR, ly - glowR, glowR * 2, glowR * 2);
    ctx.strokeStyle = '#120c12';
    ctx.lineWidth = 2;
    ctx.strokeRect(lx - 7, ly - 10, 14, 20);
    ctx.fillStyle = '#ffd98a';
    ctx.fillRect(lx - 5, ly - 8, 10, 16);
    ctx.fillStyle = '#fff3cf';
    ctx.beginPath();
    ctx.ellipse(lx, ly + 1, 3, 5.5 * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
    // Reflection column under the lantern.
    for (let i = 0; i < 7; i++) {
      const ry = y + 34 + i * 15;
      if (ry > H - 8) break;
      const wob = Math.sin(S.time * 2.4 + i * 1.9 + fx * 30) * 7;
      ctx.fillStyle = `rgba(255,190,110,${0.20 - i * 0.022})`;
      ctx.fillRect(lx + wob - 11 + i, ry, 22 - i * 2, 3);
    }
  }

  // Basket and tackle box beside the fisher; the basket fills visually.
  const bx = fisherX() - 86;
  ctx.fillStyle = '#6b4a2c';
  ctx.beginPath();
  ctx.moveTo(bx, y - 34);
  ctx.lineTo(bx + 52, y - 34);
  ctx.lineTo(bx + 46, y - 10);
  ctx.lineTo(bx + 6, y - 10);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,24,12,0.6)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(bx + 3 + i * 2, y - 28 + i * 5);
    ctx.lineTo(bx + 49 - i * 2, y - 28 + i * 5);
    ctx.stroke();
  }
  S.basket.slice(-4).forEach((f, i) => {
    drawFish(f.species, bx + 15 + i * 8, y - 37 - (i % 2) * 4, 25, -0.5 + i * 0.22, 1);
  });
  ctx.fillStyle = '#33506b';
  roundRect(fisherX() + 44, y - 30, 46, 20, 4);
  ctx.fill();
  ctx.fillStyle = '#22384e';
  ctx.fillRect(fisherX() + 44, y - 30, 46, 6);
  ctx.strokeStyle = '#16222f';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(fisherX() + 67, y - 30, 11, Math.PI, 0);
  ctx.stroke();
}

function drawFisher() {
  const x = fisherX();
  const feetY = pierY() - 12;
  const tip = rodTip();
  const handX = x + 30;
  const handY = feetY - H * 0.155;
  const lean = S.mode === 'charging' ? -S.charge * 7
    : S.mode === 'reeling' && S.fish ? S.fish.tension * 9 : 0;
  const hipY = feetY - H * 0.115;
  const shoulderX = x + 6 + lean;
  const shoulderY = feetY - H * 0.225;

  ctx.strokeStyle = '#1b1626';
  ctx.lineCap = 'round';
  // Legs and boots.
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.moveTo(x, hipY);
  ctx.lineTo(x - 13, feetY - 4);
  ctx.moveTo(x + 4, hipY);
  ctx.lineTo(x + 20, feetY - 4);
  ctx.stroke();
  ctx.fillStyle = '#120e1a';
  ctx.fillRect(x - 24, feetY - 7, 20, 7);
  ctx.fillRect(x + 12, feetY - 7, 20, 7);
  // Coat.
  ctx.fillStyle = '#274b5e';
  ctx.beginPath();
  ctx.moveTo(shoulderX - 15, shoulderY);
  ctx.quadraticCurveTo(shoulderX + 16, shoulderY - 4, shoulderX + 13, hipY + 16);
  ctx.lineTo(shoulderX - 16, hipY + 20);
  ctx.quadraticCurveTo(shoulderX - 20, shoulderY + 30, shoulderX - 15, shoulderY);
  ctx.fill();
  ctx.fillStyle = '#d98a4a'; // scarf catching the last light
  ctx.fillRect(shoulderX - 11, shoulderY - 3, 24, 8);
  ctx.beginPath();
  ctx.moveTo(shoulderX - 10, shoulderY + 4);
  ctx.lineTo(shoulderX - 22 - Math.sin(S.time * 2.2) * 3, shoulderY + 30);
  ctx.lineTo(shoulderX - 4, shoulderY + 26);
  ctx.closePath();
  ctx.fill();
  // Head and wide-brim hat.
  ctx.fillStyle = '#c98d64';
  ctx.beginPath();
  ctx.arc(shoulderX + 3, shoulderY - 17, 12.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8a5a30';
  ctx.beginPath();
  ctx.ellipse(shoulderX + 3, shoulderY - 25, 23, 5.5, -0.06, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(shoulderX + 2, shoulderY - 30, 12.5, 8.5, 0, Math.PI, 0);
  ctx.fill();
  // Arms to the rod handle.
  ctx.strokeStyle = '#1f3d4e';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(shoulderX + 8, shoulderY + 8);
  ctx.quadraticCurveTo(shoulderX + 26, shoulderY + 34, handX, handY);
  ctx.moveTo(shoulderX + 2, shoulderY + 12);
  ctx.quadraticCurveTo(shoulderX + 18, shoulderY + 42, handX - 13, handY + 13);
  ctx.stroke();
  ctx.fillStyle = '#c98d64';
  ctx.beginPath();
  ctx.arc(handX, handY, 5.5, 0, Math.PI * 2);
  ctx.arc(handX - 13, handY + 13, 5.5, 0, Math.PI * 2);
  ctx.fill();
  // Rod, bent by charge or by the fish.
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(handX - 22, handY + 20);
  ctx.quadraticCurveTo(lerp(handX, tip.x, 0.55), lerp(handY, tip.y, 0.62) - 12, tip.x, tip.y);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(240,230,200,0.55)';
  ctx.lineWidth = 1.4;
  for (let i = 1; i <= 3; i++) {
    const t = i / 3.4;
    const gx = lerp(handX, tip.x, t);
    const gy = lerp(handY, tip.y, t) - Math.sin(t * Math.PI) * 9;
    ctx.beginPath();
    ctx.arc(gx, gy + 3, 3, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Reel.
  ctx.fillStyle = '#c7a24a';
  ctx.beginPath();
  ctx.arc(handX - 6, handY + 13, 6, 0, Math.PI * 2);
  ctx.fill();
}

function drawLineAndBobber() {
  const tip = rodTip();
  ctx.strokeStyle = 'rgba(245,240,220,0.85)';
  ctx.lineWidth = 1.6;
  if (S.mode === 'charging') {
    // Dotted preview arc toward the aimed water.
    const aimPx = S.aimX * W;
    const toX = clamp(fisherX() + (aimPx - fisherX()) * (0.35 + 0.65 * S.charge),
      pierEndX() + 50, W - 36);
    const toY = waterYAt(toX);
    ctx.fillStyle = 'rgba(255,240,200,0.8)';
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      const x = lerp(tip.x, toX, t);
      const y = lerp(tip.y, toY, t) - Math.sin(t * Math.PI) * H * 0.20;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,240,200,0.65)';
    ctx.beginPath();
    ctx.ellipse(toX, toY, 17, 5.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  if (S.mode === 'flying' && S.cast) {
    const c = S.cast;
    const x = lerp(c.fromX, c.toX, c.t);
    const y = lerp(c.fromY, c.toY, c.t) - Math.sin(c.t * Math.PI) * H * 0.20;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + x) / 2, Math.min(tip.y, y) - 26, x, y);
    ctx.stroke();
    drawBobber(x, y, 0);
    return;
  }
  if ((S.mode === 'waiting' || S.mode === 'bite') && S.bobber) {
    const b = S.bobber;
    const nibbling = S.wait && S.wait.nibbling > 0;
    const dip = S.mode === 'bite' ? 13 : nibbling ? 5 : Math.sin(S.time * 2.1) * 2;
    const by = b.y + dip;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.quadraticCurveTo((tip.x + b.x) / 2, Math.min(tip.y, by) + 44, b.x, by - 8);
    ctx.stroke();
    if (S.mode === 'waiting') { // hopeful fish shadow circling the bait
      const sx = b.x + Math.cos(S.time * 0.9) * 54;
      const sy = b.y + 30 + Math.sin(S.time * 0.9) * 9;
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(Math.sin(S.time * 0.9) > 0 ? -1 : 1, 1);
      ctx.fillStyle = 'rgba(8,18,34,0.5)';
      fishSilhouette(52, Math.sin(S.time * 6) * 0.15);
      ctx.restore();
    }
    drawBobber(b.x, by, dip);
    if (S.mode === 'bite') {
      const pulse = 1 + Math.sin(S.time * 16) * 0.14;
      text('!', b.x, by - 52, { size: 46 * pulse, color: '#ffd94a', align: 'center', weight: 800 });
    }
    return;
  }
  if (S.mode === 'reeling' && S.fish) {
    const f = S.fish;
    const leapT = f.leap > 0 ? Math.sin((0.55 - f.leap) / 0.55 * Math.PI) : 0;
    const fx = f.x;
    const fy = f.y - leapT * H * 0.17;
    ctx.strokeStyle = f.tension > 0.75 ? 'rgba(255,120,90,0.95)' : 'rgba(245,240,220,0.9)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    const sag = (1 - f.tension) * 60;
    ctx.quadraticCurveTo((tip.x + fx) / 2, Math.min(tip.y, fy) + sag, fx + 26, fy - 6);
    ctx.stroke();
    if (leapT > 0.05) {
      drawFish(f.species, fx, fy, 78, -0.55 + leapT * 0.7, -1);
    } else {
      // Struggling shape just under the surface, throwing spray.
      ctx.save();
      ctx.globalAlpha = 0.82;
      drawFish(f.species, fx, fy + 8, 76, Math.sin(S.time * 7) * 0.12, -1);
      ctx.restore();
      if (Math.sin(S.time * 13) > 0.55) splash(fx - 20, f.y - 6, 2);
    }
    return;
  }
  // Idle: line hangs from the tip with the bobber at rest.
  const hx = tip.x + 4;
  const hy = tip.y + 52 + Math.sin(S.time * 1.6) * 3;
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  ctx.quadraticCurveTo(tip.x + 10, tip.y + 30, hx, hy - 8);
  ctx.stroke();
  drawBobber(hx, hy, 0);
  if (S.mode === 'aim') {
    const aimPx = S.aimX * W;
    ctx.strokeStyle = 'rgba(255,240,200,0.4)';
    ctx.setLineDash([5, 6]);
    ctx.beginPath();
    ctx.ellipse(aimPx, waterYAt(aimPx), 20, 6.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
function drawBobber(x, y, dip) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(S.time * 2.3) * 0.08);
  ctx.strokeStyle = '#e8e2d2';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, -16);
  ctx.lineTo(0, 2);
  ctx.stroke();
  ctx.fillStyle = '#d63d2a';
  ctx.beginPath();
  ctx.arc(0, 0, 8, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = '#f4efe2';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI);
  ctx.fill();
  ctx.fillStyle = '#ffd94a';
  ctx.beginPath();
  ctx.arc(0, -17, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  if (dip <= 2) {
    ctx.strokeStyle = 'rgba(220,238,255,0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 15 + Math.sin(S.time * 2.1) * 3, 4.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------- HUD
function panelBox(x, y, w, h) {
  ctx.fillStyle = 'rgba(10,18,34,0.82)';
  roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,205,130,0.45)';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function drawHUD() {
  S.clickZones = [];
  // Title + day clock, top left.
  text('LANTERN TIDE', 22, 30, { size: 25, color: '#ffe3ae', weight: 800 });
  text(`Day ${S.day} · dusk on Lantern Lake`, 22, 56, { size: 14.5, color: 'rgba(240,230,205,0.85)' });
  const clockW = 168;
  ctx.fillStyle = 'rgba(10,18,34,0.55)';
  roundRect(22, 70, clockW, 10, 5);
  ctx.fill();
  const frac = S.dayLeft / DAY_SECONDS;
  ctx.fillStyle = frac > 0.3 ? '#f2a65a' : '#e05a4a';
  roundRect(22, 70, Math.max(8, clockW * frac), 10, 5);
  ctx.fill();
  text(frac > 0.55 ? 'sunset' : frac > 0.25 ? 'twilight' : 'lantern-light',
    22 + clockW + 10, 75, { size: 13, color: 'rgba(240,230,205,0.8)' });

  // Coins, catches, basket: the day's worth, top right.
  const bw = 318;
  panelBox(W - bw - 18, 16, bw, 62);
  text(`Coins ${S.coins}c`, W - bw + 2, 36, { size: 18, color: '#ffd94a', weight: 800 });
  text(`Caught today ${S.todayCaught}`, W - bw + 2, 60, { size: 15.5 });
  text(`Basket ${S.basket.length} fish · ${basketValue()}c`, W - 34, 36,
    { size: 15.5, align: 'right' });
  text(`Day worth ${S.todayValue}c`, W - 34, 60,
    { size: 15.5, align: 'right', color: '#a8d8a8' });

  // Bait selector, bottom left; log/shop buttons bottom right.
  BAITS.forEach((bait, i) => {
    const x = 18 + i * 152;
    const y = H - 58;
    const active = S.bait === i;
    ctx.fillStyle = active ? 'rgba(120,72,28,0.92)' : 'rgba(10,18,34,0.72)';
    roundRect(x, y, 144, 42, 10);
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd94a' : 'rgba(255,205,130,0.35)';
    ctx.lineWidth = active ? 2.2 : 1.3;
    ctx.stroke();
    text(`${i + 1} ${bait.name}`, x + 12, y + 15, { size: 14.5, weight: 700 });
    text(bait.cost ? `${bait.cost}c a cast` : 'free', x + 12, y + 31,
      { size: 12.5, color: 'rgba(240,230,205,0.75)' });
    S.clickZones.push({ x, y, w: 144, h: 42, action: () => selectBait(i) });
  });
  [['L', 'Log', 'log'], ['B', 'Shop', 'shop']].forEach(([key, label, name], i) => {
    const x = W - 18 - (2 - i) * 112;
    const y = H - 58;
    ctx.fillStyle = S.panel === name ? 'rgba(120,72,28,0.92)' : 'rgba(10,18,34,0.72)';
    roundRect(x, y, 104, 42, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,205,130,0.35)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    text(`${key} · ${label}`, x + 52, y + 21, { size: 15, align: 'center', weight: 700 });
    S.clickZones.push({ x, y, w: 104, h: 42, action: () => togglePanel(name) });
  });

  drawPrompt();
  if (S.mode === 'charging') drawChargeMeter();
  if (S.mode === 'reeling' && S.fish) drawTensionMeter();
  if (S.mode === 'caught' && S.lastCatch) drawCatchCard();
  if (S.panel === 'log') drawLogPanel();
  if (S.panel === 'shop') drawShopPanel();
  if (S.mode === 'dayend') drawDayEnd();
}

function drawPrompt() {
  let prompt = '';
  if (S.panel === 'shop') prompt = 'S sell the basket · Q/W/E buy upgrades · B or Esc to close';
  else if (S.panel === 'log') prompt = 'L or Esc to close the log';
  else if (S.mode === 'aim') prompt = 'Aim with mouse or A/D · hold SPACE / mouse to charge the cast';
  else if (S.mode === 'charging') prompt = 'Release to throw — farther water hides rarer fish';
  else if (S.mode === 'flying') prompt = '…';
  else if (S.mode === 'waiting') prompt = 'Small dips are nibbles. Wait for the dive…';
  else if (S.mode === 'bite') prompt = 'STRIKE NOW!';
  else if (S.mode === 'reeling') prompt = S.fish && S.fish.run > 0
    ? 'It is running — release to ease the tension!'
    : 'Hold to reel · release when it runs';
  else if (S.mode === 'caught') prompt = 'Press SPACE or click to cast again · B to sell at the shop';
  else if (S.mode === 'dayend') prompt = 'Press N to fish the next day';
  const recent = S.time - S.messageAt < 4.5 && S.message;
  const line = recent ? S.message : prompt;
  if (!line) return;
  ctx.font = '600 17px Georgia, serif';
  const w = Math.min(W - 40, ctx.measureText(line).width + 44);
  ctx.fillStyle = 'rgba(10,18,34,0.78)';
  roundRect((W - w) / 2, H - 108, w, 38, 19);
  ctx.fill();
  ctx.strokeStyle = S.mode === 'bite' ? '#ffd94a' : 'rgba(255,205,130,0.4)';
  ctx.lineWidth = S.mode === 'bite' ? 2.4 : 1.3;
  ctx.stroke();
  text(line, W / 2, H - 89, {
    size: 17, align: 'center',
    color: S.mode === 'bite' ? '#ffd94a' : '#f4ead2',
    weight: S.mode === 'bite' ? 800 : 600,
  });
}

function drawChargeMeter() {
  const w = 300;
  const x = (W - w) / 2;
  const y = H * 0.30;
  text('CAST POWER', W / 2, y - 20, { size: 14, align: 'center', color: '#ffe3ae', weight: 800 });
  ctx.fillStyle = 'rgba(10,18,34,0.7)';
  roundRect(x, y, w, 18, 9);
  ctx.fill();
  const grad = ctx.createLinearGradient(x, 0, x + w, 0);
  grad.addColorStop(0, '#7fb069');
  grad.addColorStop(0.6, '#f2a65a');
  grad.addColorStop(1, '#e05a4a');
  ctx.fillStyle = grad;
  roundRect(x + 3, y + 3, Math.max(6, (w - 6) * S.charge), 12, 6);
  ctx.fill();
}

function drawTensionMeter() {
  const f = S.fish;
  const w = 380;
  const x = (W - w) / 2;
  const y = 96;
  panelBox(x - 16, y - 34, w + 32, 96);
  text(f.run > 0 ? 'LINE TENSION — IT RUNS!' : 'LINE TENSION', W / 2, y - 16,
    { size: 15, align: 'center', color: f.tension > 0.75 ? '#ff9a7a' : '#ffe3ae', weight: 800 });
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(x, y, w, 18, 9);
  ctx.fill();
  // Safe / warning / SNAP zones.
  const zones = [[0, 0.55, '#7fb069'], [0.55, 0.8, '#f2c14e'], [0.8, 1, '#e05a4a']];
  for (const [a, b, color] of zones) {
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(x + a * w, y + 3, (b - a) * w, 12);
  }
  ctx.globalAlpha = 1;
  const fillW = clamp(f.tension, 0, 1) * w;
  ctx.fillStyle = f.tension > 0.8 ? '#ff5a3c' : f.tension > 0.55 ? '#f2c14e' : '#a8d8a8';
  roundRect(x + 2, y + 2, Math.max(6, fillW - 4), 14, 7);
  ctx.fill();
  text('SNAP', x + w - 4, y + 34, { size: 12.5, align: 'right', color: '#ff9a7a', weight: 800 });
  // Distance to the pier.
  const distFrac = clamp(1 - f.dist / 112, 0, 1);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(x, y + 28, w - 64, 9, 4.5);
  ctx.fill();
  ctx.fillStyle = '#8fc7e8';
  roundRect(x + 2, y + 30, Math.max(5, (w - 68) * distFrac), 5, 2.5);
  ctx.fill();
  text('to pier', x, y + 48, { size: 12, color: 'rgba(240,230,205,0.75)' });
}

function drawCatchCard() {
  const c = S.lastCatch;
  const w = 420;
  const h = 196;
  const x = (W - w) / 2;
  const y = H * 0.20;
  panelBox(x, y, w, h);
  text('CAUGHT!', W / 2, y + 30, { size: 21, align: 'center', color: '#ffd94a', weight: 800 });
  drawFish(c.species, W / 2, y + 86, 118, -0.08, 1);
  text(`${c.species.name} · ${RARITY_LABEL[c.species.rarity]}`, W / 2, y + 140,
    { size: 20, align: 'center', weight: 800 });
  text(`${c.kg.toFixed(1)} kg · worth ${c.value}c · #${c.count} in the log · ` +
    `catch ${S.todayCaught} today`, W / 2, y + 168,
    { size: 15, align: 'center', color: 'rgba(240,230,205,0.9)' });
}

function drawLogPanel() {
  const w = Math.min(560, W - 48);
  const h = 452;
  const x = (W - w) / 2;
  const y = Math.max(86, (H - h) / 2);
  panelBox(x, y, w, h);
  text('Fishing Log — Lantern Lake', W / 2, y + 34, { size: 22, align: 'center', weight: 800, color: '#ffe3ae' });
  text(`Today: ${S.todayCaught} fish caught, worth ${S.todayValue}c · basket ${basketValue()}c unsold`,
    W / 2, y + 62, { size: 15, align: 'center', color: '#a8d8a8' });
  SPECIES.forEach((sp, i) => {
    const rowY = y + 100 + i * 42;
    const entry = S.log[sp.id];
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      roundRect(x + 16, rowY - 19, w - 32, 38, 8);
      ctx.fill();
    }
    ctx.save();
    if (entry.count === 0) ctx.globalAlpha = 0.32;
    drawFish(sp, x + 66, rowY, 46, 0, 1);
    ctx.restore();
    text(entry.count ? sp.name : '???', x + 116, rowY - 8, { size: 16.5, weight: 700 });
    text(RARITY_LABEL[sp.rarity], x + 116, rowY + 11,
      { size: 12.5, color: sp.rarity >= 2 ? '#ffd94a' : 'rgba(240,230,205,0.65)' });
    text(entry.count ? `caught ${entry.count} · best ${entry.best.toFixed(1)} kg` : 'not yet caught',
      x + w - 28, rowY, { size: 15, align: 'right' });
  });
}

function drawShopPanel() {
  const w = Math.min(600, W - 48);
  const h = 452;
  const x = (W - w) / 2;
  const y = Math.max(86, (H - h) / 2);
  panelBox(x, y, w, h);
  text('Pier Shop', W / 2, y + 34, { size: 24, align: 'center', weight: 800, color: '#ffe3ae' });
  text(`Coins ${S.coins}c · today worth ${S.todayValue}c so far`,
    W / 2, y + 62, { size: 15, align: 'center', color: '#a8d8a8' });
  // Sell row.
  const sellY = y + 92;
  ctx.fillStyle = S.basket.length ? 'rgba(90,120,60,0.55)' : 'rgba(255,255,255,0.05)';
  roundRect(x + 22, sellY, w - 44, 62, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(168,216,168,0.5)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  text(`Sell the basket — ${S.basket.length} fish`, x + 42, sellY + 21, { size: 18, weight: 800 });
  text(S.basket.length
    ? S.basket.map((f) => f.species.name).slice(0, 3).join(', ') + (S.basket.length > 3 ? '…' : '')
    : 'empty — go catch something', x + 42, sellY + 43,
  { size: 13.5, color: 'rgba(240,230,205,0.8)' });
  text(`${basketValue()}c`, x + w - 42, sellY + 31,
    { size: 22, align: 'right', color: '#ffd94a', weight: 800 });
  text('S', x + w - 42, sellY + 52, { size: 12, align: 'right', color: 'rgba(240,230,205,0.6)' });
  S.clickZones.push({ x: x + 22, y: sellY, w: w - 44, h: 62, action: sellBasket });
  // Upgrades.
  UPGRADES.forEach((up, i) => {
    const rowY = y + 176 + i * 78;
    const level = S.upgrades[up.id];
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    roundRect(x + 22, rowY, w - 44, 66, 12);
    ctx.fill();
    text(up.name, x + 42, rowY + 22, { size: 18, weight: 800 });
    text(up.note, x + 42, rowY + 45, { size: 13.5, color: 'rgba(240,230,205,0.8)' });
    for (let p = 0; p < 3; p++) {
      ctx.fillStyle = p < level ? '#ffd94a' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(x + w - 196 + p * 24, rowY + 33, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    text(level >= 3 ? 'MAX' : `${upgradeCost(up)}c`, x + w - 42, rowY + 24,
      { size: 19, align: 'right', color: '#ffd94a', weight: 800 });
    text(`key ${up.key}`, x + w - 42, rowY + 47,
      { size: 12, align: 'right', color: 'rgba(240,230,205,0.6)' });
    S.clickZones.push({ x: x + 22, y: rowY, w: w - 44, h: 66, action: () => buyUpgrade(up) });
  });
  text('Better bait (keys 1–3) draws rarer fish on every cast.',
    W / 2, y + h - 24, { size: 13.5, align: 'center', color: 'rgba(240,230,205,0.7)' });
}

function drawDayEnd() {
  ctx.fillStyle = 'rgba(4,8,20,0.55)';
  ctx.fillRect(0, 0, W, H);
  const w = 460;
  const h = 260;
  const x = (W - w) / 2;
  const y = (H - h) / 2;
  panelBox(x, y, w, h);
  text(`Day ${S.day} is done`, W / 2, y + 44, { size: 27, align: 'center', weight: 800, color: '#ffe3ae' });
  text(`Fish caught today: ${S.todayCaught}`, W / 2, y + 96, { size: 18, align: 'center' });
  text(`What the day was worth: ${S.todayValue}c`, W / 2, y + 128, { size: 18, align: 'center', color: '#a8d8a8' });
  text(`Basket unsold: ${basketValue()}c · coins ${S.coins}c`, W / 2, y + 160,
    { size: 16, align: 'center', color: 'rgba(240,230,205,0.85)' });
  text('Press N for the next dusk', W / 2, y + 212,
    { size: 17, align: 'center', color: '#ffd94a', weight: 800 });
}

// Cover-only summary card: log + shop value beside the leaping fish, so a
// single screenshot shows water, line, fish, count and the day's worth.
function drawCoverCard() {
  const w = 300;
  const x = W - w - 26;
  const y = H * 0.30;
  panelBox(x, y, w, 234);
  text('Fishing Log', x + 22, y + 30, { size: 19, weight: 800, color: '#ffe3ae' });
  const rows = SPECIES.filter((sp) => S.log[sp.id].count > 0).slice(0, 4);
  rows.forEach((sp, i) => {
    const rowY = y + 66 + i * 34;
    drawFish(sp, x + 44, rowY, 38, 0, 1);
    text(sp.name, x + 82, rowY, { size: 14.5, weight: 700 });
    text(`×${S.log[sp.id].count}`, x + w - 22, rowY, { size: 15, align: 'right' });
  });
  ctx.strokeStyle = 'rgba(255,205,130,0.35)';
  ctx.beginPath();
  ctx.moveTo(x + 20, y + 190);
  ctx.lineTo(x + w - 20, y + 190);
  ctx.stroke();
  text(`Caught today ${S.todayCaught} · day worth ${S.todayValue}c`,
    x + 22, y + 212, { size: 15, color: '#a8d8a8', weight: 700 });
}

// ---------------------------------------------------------------- shots
// Deterministic staged states for screenshots: the same rendering and
// state a player reaches, set up directly with a seeded lake.
function stageShot(name) {
  S.coins = 86;
  S.dayLeft = DAY_SECONDS * 0.62;
  const demo = [
    [SPECIES[1], 0.8, 13], [SPECIES[0], 0.4, 6], [SPECIES[4], 1.2, 29],
    [SPECIES[2], 0.6, 9], [SPECIES[3], 1.7, 31], [SPECIES[1], 0.9, 14],
    [SPECIES[5], 2.1, 26],
  ];
  S.basket = demo.map(([species, kg, value]) => ({ species, kg, value }));
  for (const f of S.basket) {
    S.log[f.species.id].count += 1;
    S.log[f.species.id].best = Math.max(S.log[f.species.id].best, f.kg);
  }
  S.todayCaught = 7;
  S.todayValue = 128;
  S.bait = 1;
  if (name === 'cover') {
    S.mode = 'reeling';
    const sp = SPECIES[4]; // Amber Trout, mid-leap on the line
    S.fish = {
      species: sp, kg: 1.4, value: 34, dist: 42, tension: 0.62,
      run: 1, runAt: 0, leap: 0.30, x: W * 0.60, y: waterYAt(W * 0.60) + 10,
    };
    say('Hooked! Hold to reel — ease off when it runs.');
  } else if (name === 'cast') {
    S.mode = 'waiting';
    S.bobber = { x: W * 0.70, y: waterYAt(W * 0.70), dip: 0 };
    S.wait = { biteAt: 1e9, nibbleAt: 1e9, nibbling: 0 };
    setStatus('Bobber down. Small dips are nibbles — strike only when it dives.');
  } else if (name === 'reel') {
    S.mode = 'reeling';
    S.fish = {
      species: SPECIES[5], kg: 2.6, value: 78, dist: 58, tension: 0.84,
      run: 1, runAt: 0, leap: 0.42, x: W * 0.66, y: waterYAt(W * 0.66) + 12,
    };
    say('It runs — ease off the reel!');
  } else if (name === 'shop') {
    S.mode = 'aim';
    S.panel = 'shop';
    setStatus('Pier shop open.');
  }
}
if (SHOT) stageShot(SHOT);
else setStatus('Lantern Tide. Hold SPACE or the mouse to charge a cast.');

// Read-only snapshot for automated play-testing; harmless in normal play.
window.__lanternTide = {
  state: () => ({
    mode: S.mode, panel: S.panel, coins: S.coins, bait: S.bait,
    todayCaught: S.todayCaught, todayValue: S.todayValue,
    basket: S.basket.length, basketValue: basketValue(),
    status: statusEl.textContent,
    fish: S.fish ? S.fish.species.name : null,
    tension: S.fish ? Number(S.fish.tension.toFixed(2)) : null,
    dist: S.fish ? Math.round(S.fish.dist) : null,
    running: S.fish ? S.fish.run > 0 : false,
  }),
};

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  drawSky();
  drawWater();
  drawPier();
  drawFisher();
  drawLineAndBobber();
  if (SHOT === 'cover') drawCoverCard();
  drawHUD();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
