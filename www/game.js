/* =====================================================================
   SALAR DEV AI  -  2D side-scrolling action platformer (HTML5 canvas)
   Runs in any modern browser and inside an Android WebView (Capacitor).
   Everything visual except the 7 supplied photos/sheets is generated in
   code and pre-baked onto offscreen canvases at startup.
   ===================================================================== */
(() => {
'use strict';

/* ------------------------------------------------------------------ */
/* CONFIG (tweak gameplay here)                                       */
/* ------------------------------------------------------------------ */
const VH = 540;                     // virtual height (px). Width adapts 840..1200 to the screen aspect
const VW_MIN = 840, VW_MAX = 1200;
const GROUND = 452;                 // y of the grass line
const GRAV = 2300;
const BAKE = 2;                     // resolution multiplier for baked sprites / ground tile
const HERO_H = 118, ENEMY_H = 128, BOSS_H = 196;

const BOSS_MARKS = 99;              // boss appears here
const WIN_MARKS = 100;
const BOSS_MAX_HP = 14;             // punch = 1, stomp = 2
const CONTACT_PENALTY = 1;          // marks lost when a rival (or the boss) touches you. 0 = harmless
const MOVE_SPEED = 330, JUMP_V = 880;

// Older Android WebViews (before Chrome 99) lack CanvasRenderingContext2D.roundRect
if (typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.max(0, Math.min(typeof r === 'number' ? r : (r && r[0]) || 0, w / 2, h / 2));
    this.moveTo(x + r, y);
    this.arcTo(x + w, y, x + w, y + h, r);
    this.arcTo(x + w, y + h, x, y + h, r);
    this.arcTo(x, y + h, x, y, r);
    this.arcTo(x, y, x + w, y, r);
    this.closePath();
  };
}

const TAU = Math.PI * 2;
const clamp =(v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);

/* ------------------------------------------------------------------ */
/* ASSET MAP  (crop rectangles measured on the supplied sheets)       */
/* rect = [x0, y0, x1, y1] in sheet pixels                            */
/* ------------------------------------------------------------------ */
const HEROES = [
  { id: 'konain',  name: 'Konain',  src: 'assets/sheets/konain.jpeg',
    portrait: [265, 178, 591, 1112],
    minis: [[45, 650, 122, 798], [45, 806, 129, 949], [36, 958, 141, 1095]],   // stacked: idle, walk, punch
    face: [622, 806, 818, 1032], shadowFix: true },
  { id: 'huzaifa', name: 'Huzaifa', src: 'assets/sheets/huzaifa.jpeg',
    portrait: [281, 208, 580, 953],
    minis: [[53, 965, 132, 1122], [169, 962, 255, 1123], [277, 965, 398, 1123]],
    face: [638, 895, 826, 1083] },
  { id: 'faizan',  name: 'Faizan',  src: 'assets/sheets/faizan.jpeg',
    portrait: [249, 120, 570, 1108],
    minis: [[32, 944, 102, 1108], [114, 944, 198, 1108], [204, 948, 308, 1108]],
    face: [618, 838, 826, 1054] },
  { id: 'taha',    name: 'Taha',    src: 'assets/sheets/taha.jpeg',
    portrait: [280, 351, 505, 1089],
    minis: [[51, 802, 110, 929], [116, 807, 186, 929], [191, 810, 269, 929]],
    face: [632, 872, 835, 1076] },
];
const PHOTOS = {
  enemy: 'assets/photos/enemy.jpeg',                // boy on the orange chair with a book (faces left)
  boss: 'assets/photos/boss.jpeg',                  // white shirt + yellow-striped tie, squinting
  bossDefeated: 'assets/photos/boss_defeated.jpeg', // turned away
};

/* ------------------------------------------------------------------ */
/* DOM                                                                */
/* ------------------------------------------------------------------ */
const $ = (s) => document.querySelector(s);
const canvas = $('#game');
const ctx = canvas.getContext('2d', { alpha: false });
const screens = { loading: $('#screen-loading'), start: $('#screen-start'), select: $('#screen-select'), victory: $('#screen-victory') };
const controlsEl = $('#controls');
const isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || (window.matchMedia && matchMedia('(pointer: coarse)').matches);

function showScreen(name) {
  for (const k in screens) screens[k].classList.toggle('show', k === name);
}

/* ------------------------------------------------------------------ */
/* VIEW / RESIZE  (DPR capped at 2, fixed virtual height)             */
/* ------------------------------------------------------------------ */
const view = { W: 960, H: VH, scale: 1, dpr: 1, cssW: 960, cssH: VH };
function resize() {
  const ww = window.innerWidth, wh = window.innerHeight;
  const vw = Math.round(clamp(VH * (ww / wh), VW_MIN, VW_MAX));
  const fit = Math.min(ww / vw, wh / VH);
  view.W = vw;
  view.cssW = Math.max(1, Math.floor(vw * fit));
  view.cssH = Math.max(1, Math.floor(VH * fit));
  view.dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.style.width = view.cssW + 'px';
  canvas.style.height = view.cssH + 'px';
  canvas.style.left = Math.floor((ww - view.cssW) / 2) + 'px';
  canvas.style.top = Math.floor((wh - view.cssH) / 2) + 'px';
  canvas.width = Math.round(view.cssW * view.dpr);
  canvas.height = Math.round(view.cssH * view.dpr);
  view.scale = canvas.width / view.W;
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));
resize();

/* ------------------------------------------------------------------ */
/* AUDIO  (Web Audio, unlocked on first touch / key / click)          */
/* ------------------------------------------------------------------ */
let actx = null, master = null, muted = false;
function unlockAudio() {
  try {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      actx = new AC();
      master = actx.createGain();
      master.gain.value = 0.22;
      master.connect(actx.destination);
    }
    if (actx.state === 'suspended') actx.resume();
  } catch (e) { /* audio is optional */ }
}
function tone(freq, dur = 0.1, type = 'square', vol = 0.4, slide = 0, delay = 0) {
  if (!actx || muted) return;
  try {
    const t = actx.currentTime + delay;
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.03);
  } catch (e) { /* ignore */ }
}
const SFX = {
  click: () => tone(660, 0.07, 'square', 0.25, 220),
  jump: () => tone(340, 0.16, 'square', 0.28, 380),
  punch: () => tone(200, 0.08, 'sawtooth', 0.3, -90),
  pop: () => { tone(520, 0.08, 'square', 0.32, 420); tone(880, 0.12, 'triangle', 0.28, 260, 0.05); },
  stomp: () => { tone(260, 0.1, 'square', 0.3, -120); tone(700, 0.1, 'triangle', 0.25, 300, 0.04); },
  hurt: () => tone(230, 0.28, 'sawtooth', 0.38, -150),
  shoot: () => tone(330, 0.2, 'sine', 0.3, -150),
  bossHit: () => { tone(150, 0.2, 'sawtooth', 0.4, -60); tone(420, 0.15, 'square', 0.3, 200, 0.03); },
  bossIn: () => { tone(110, 0.6, 'sawtooth', 0.35, 60); tone(165, 0.6, 'square', 0.2, 60, 0.15); },
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.28, 'triangle', 0.35, 0, i * 0.12)),
};
const muteBtn = $('#btn-mute');
muteBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
muteBtn.addEventListener('click', () => {
  unlockAudio();
  muted = !muted;
  muteBtn.innerHTML = muted ? '&#128263;' : '&#128266;';
  muteBtn.classList.toggle('off', muted);
  if (!muted) SFX.click();
});

/* ------------------------------------------------------------------ */
/* PIXEL PROCESSING  (background removal on offscreen canvases)       */
/* ------------------------------------------------------------------ */
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
function erode(m, w, h) {            // 4-neighbour erosion, border = background
  const o = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    let i = y * w + 1;
    for (let x = 1; x < w - 1; x++, i++) if (m[i] && m[i - 1] && m[i + 1] && m[i - w] && m[i + w]) o[i] = 1;
  }
  return o;
}
function dilate(m, w, h) {
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (m[i] || (x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w])) o[i] = 1;
    }
  }
  return o;
}
function floodFromBorder(near, w, h) {   // pixels flagged in `near` that connect to the image border
  const bg = new Uint8Array(w * h), st = new Int32Array(w * h);
  let sp = 0;
  const push = (i) => { if (near[i] && !bg[i]) { bg[i] = 1; st[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp) {
    const i = st[--sp], x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < w * (h - 1)) push(i + w);
  }
  return bg;
}
function largestComponent(m, w, h) {
  const lab = new Int32Array(w * h), st = new Int32Array(w * h);
  let n = 0, best = 0, bestSize = 0;
  for (let s = 0; s < w * h; s++) {
    if (!m[s] || lab[s]) continue;
    n++;
    let sp = 0, size = 0;
    st[sp++] = s; lab[s] = n;
    while (sp) {
      const i = st[--sp], x = i % w;
      size++;
      let j;
      if (x > 0 && m[j = i - 1] && !lab[j]) { lab[j] = n; st[sp++] = j; }
      if (x < w - 1 && m[j = i + 1] && !lab[j]) { lab[j] = n; st[sp++] = j; }
      if (i >= w && m[j = i - w] && !lab[j]) { lab[j] = n; st[sp++] = j; }
      if (i < w * (h - 1) && m[j = i + w] && !lab[j]) { lab[j] = n; st[sp++] = j; }
    }
    if (size > bestSize) { bestSize = size; best = n; }
  }
  return { lab, best };
}
/* remove the pale ground-shadow ellipse (and white pockets it encloses) in the lower `band` of a sprite */
function stripShadow(fg, bg, d, w, h, band) {
  let top = h, bottom = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fg[y * w + x]) { if (y < top) top = y; if (y > bottom) bottom = y; }
  if (bottom <= top) return fg;
  const yStart = top + Math.floor((1 - band) * (bottom - top + 1));
  const removed = new Uint8Array(w * h), st = new Int32Array(w * h);
  let sp = 0;
  const light = (i) => { const p = i * 4, r = d[p], g = d[p + 1], b = d[p + 2]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mn >= 165 && (mx - mn) <= 34; };
  for (let i = 0; i < w * h; i++) if (bg[i]) { removed[i] = 1; st[sp++] = i; }
  const tryPush = (j) => { if (!removed[j] && ((j / w) | 0) >= yStart && fg[j] && light(j)) { removed[j] = 1; st[sp++] = j; } };
  while (sp) {
    const i = st[--sp], x = i % w;
    if (x > 0) tryPush(i - 1);
    if (x < w - 1) tryPush(i + 1);
    if (i >= w) tryPush(i - w);
    if (i < w * (h - 1)) tryPush(i + w);
  }
  const out = fg.slice();
  for (let i = 0; i < w * h; i++) if (removed[i]) out[i] = 0;
  return out;
}
/**
 * Cut one sprite out of `img` (region `rect`) and make its background transparent.
 * mode 'white' = white sheet background, 'black' = black cut-out photo background.
 */
function cutSprite(img, rect, opts = {}) {
  const mode = opts.mode || 'white';
  const x0 = Math.max(0, rect[0]), y0 = Math.max(0, rect[1]);
  const x1 = Math.min(img.width, rect[2]), y1 = Math.min(img.height, rect[3]);
  const w = x1 - x0, h = y1 - y0, n = w * h;
  const src = makeCanvas(w, h);
  const sctx = src.getContext('2d', { willReadFrequently: true });
  sctx.drawImage(img, x0, y0, w, h, 0, 0, w, h);
  const id = sctx.getImageData(0, 0, w, h);      // throws on tainted canvas (file://) -> handled by boot()
  const d = id.data;
  const near = new Uint8Array(n);
  if (mode === 'white') { for (let i = 0; i < n; i++) { const p = i * 4; near[i] = Math.min(d[p], d[p + 1], d[p + 2]) >= 228 ? 1 : 0; } }
  else { for (let i = 0; i < n; i++) { const p = i * 4; near[i] = Math.max(d[p], d[p + 1], d[p + 2]) <= 14 ? 1 : 0; } }
  const bg = floodFromBorder(near, w, h);
  let fg = new Uint8Array(n);
  for (let i = 0; i < n; i++) fg[i] = bg[i] ? 0 : 1;
  fg = dilate(erode(fg, w, h), w, h);                          // opening: kills specks and JPEG fringe
  if (opts.shadowBand) { fg = stripShadow(fg, bg, d, w, h, opts.shadowBand); fg = dilate(erode(fg, w, h), w, h); }
  if (mode === 'black') {                                        // fill holes (dark clothing / backpack)
    const inv = new Uint8Array(n);
    for (let i = 0; i < n; i++) inv[i] = fg[i] ? 0 : 1;
    const outside = floodFromBorder(inv, w, h);
    for (let i = 0; i < n; i++) if (!fg[i] && !outside[i]) fg[i] = 1;
  }
  fg = erode(fg, w, h);
  // keep only the main figure (drops neighbouring sprites / dust)
  const dil = dilate(dilate(dilate(fg, w, h), w, h), w, h);
  const { lab, best } = largestComponent(dil, w, h);
  for (let i = 0; i < n; i++) if (fg[i] && lab[i] !== best) fg[i] = 0;
  // bbox
  let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (fg[y * w + x]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  if (bx1 < 0) { bx0 = 0; by0 = 0; bx1 = w - 1; by1 = h - 1; }
  // soften edges for photos (box blur on the mask)
  let alpha;
  if (opts.feather) {
    alpha = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += fg[i + dy * w + dx];
      alpha[i] = Math.round((s / 9) * 255);
    }
  } else {
    alpha = fg;
  }
  const ow = bx1 - bx0 + 1, oh = by1 - by0 + 1;
  const out = makeCanvas(ow, oh);
  const octx = out.getContext('2d');
  const od = octx.createImageData(ow, oh);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const si = (y + by0) * w + (x + bx0), sp4 = si * 4, op = (y * ow + x) * 4;
    od.data[op] = d[sp4]; od.data[op + 1] = d[sp4 + 1]; od.data[op + 2] = d[sp4 + 2];
    od.data[op + 3] = opts.feather ? alpha[si] : (fg[si] ? 255 : 0);
  }
  octx.putImageData(od, 0, 0);
  return out;
}
function resizeToHeight(src, th) {
  let c = src;
  while (c.height > th * 2) {
    const n = makeCanvas(c.width / 2, c.height / 2);
    const x = n.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, n.width, n.height);
    c = n;
  }
  const k = th / c.height;
  const out = makeCanvas(c.width * k, th);
  const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, out.width, out.height);
  return out;
}
function makeFlash(src) {            // white silhouette used for hit flashes / pop ghosts
  const c = makeCanvas(src.width, src.height);
  const x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  return c;
}
function fadeBottom(c, frac) {
  const x = c.getContext('2d');
  const h = Math.round(c.height * frac);
  const g = x.createLinearGradient(0, c.height - h, 0, c.height);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = g; x.fillRect(0, c.height - h, c.width, h);
  x.globalCompositeOperation = 'source-over';
}
function squareFace(img, rect, size) {   // cover-crop a face card into a square
  const [x0, y0, x1, y1] = rect;
  const w = x1 - x0, h = y1 - y0, s = Math.min(w, h);
  const c = makeCanvas(size, size);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  const sy = y0 + Math.min(h - s, 6);
  x.drawImage(img, x0 + (w - s) / 2, sy, s, s, 0, 0, size, size);
  return c;
}

/* ------------------------------------------------------------------ */
/* BAKED ART  (everything is drawn once, then blitted)                */
/* ------------------------------------------------------------------ */
const ART = { hills: [], clouds: [], ground: null, groundTop: 18, groundH: 0, sun: null, orb: null, hudFrames: {}, enemy: null, enemyFlash: null, boss: null, bossFlash: null, bossDown: null, bossDownFlash: null };
const TILE_W = 256;

function seeded(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); n = n ^ (n >>> 15); return (n >>> 0) / 4294967296; }

function bakeHills() {
  const W = 1920;
  const defs = [
    { speed: 0.10, base: 300, amps: [26, 14, 7], ks: [2, 5, 11], ph: [0.4, 1.7, 2.9], top: '#b4e2cf', bot: '#9ad6bd', trees: 0, rim: 'rgba(255,255,255,.35)' },
    { speed: 0.20, base: 345, amps: [30, 16, 8], ks: [3, 6, 13], ph: [2.1, 0.3, 4.1], top: '#86cfa3', bot: '#6fc293', trees: 0, rim: 'rgba(255,255,255,.28)' },
    { speed: 0.36, base: 392, amps: [26, 14, 6], ks: [4, 7, 15], ph: [1.2, 3.6, 0.8], top: '#5fbb78', bot: '#47a869', trees: 22, rim: 'rgba(255,255,255,.22)' },
    { speed: 0.55, base: 430, amps: [16, 9, 5], ks: [5, 9, 17], ph: [3.3, 1.1, 2.4], top: '#46a65b', bot: '#348f4b', trees: 30, rim: 'rgba(210,255,200,.28)' },
  ];
  defs.forEach((d, li) => {
    const minTop = d.base - d.amps.reduce((a, b) => a + b, 0) - 46;     // room for tree tops
    const H = Math.ceil(VH - minTop);
    const c = makeCanvas(W, H);
    const x = c.getContext('2d');
    const yAt = (px) => d.base + d.amps.reduce((s, a, i) => s + a * Math.sin(TAU * d.ks[i] * px / W + d.ph[i]), 0) - minTop;
    const rnd = seeded(900 + li * 37);
    // trees / bushes sit behind the ridge fill so the fill overlaps their trunks
    if (d.trees) {
      for (let t = 0; t < d.trees; t++) {
        const px = rnd() * W, r = 14 + rnd() * 14, ty = yAt(px) - r * 0.4;
        for (const off of [-W, 0, W]) {
          const cx = px + off;
          if (cx < -60 || cx > W + 60) continue;
          const g = x.createRadialGradient(cx - r * 0.3, ty - r * 0.4, 1, cx, ty, r * 1.2);
          g.addColorStop(0, li === 2 ? '#7dd08a' : '#5cba6c'); g.addColorStop(1, li === 2 ? '#3f9c58' : '#2f8545');
          x.fillStyle = g;
          x.beginPath(); x.arc(cx, ty, r, 0, TAU); x.arc(cx - r * 0.8, ty + r * 0.3, r * 0.7, 0, TAU); x.arc(cx + r * 0.8, ty + r * 0.3, r * 0.7, 0, TAU); x.fill();
        }
      }
    }
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, d.top); g.addColorStop(1, d.bot);
    x.fillStyle = g;
    x.beginPath(); x.moveTo(0, H);
    for (let px = 0; px <= W; px += 6) x.lineTo(px, yAt(px));
    x.lineTo(W, H); x.closePath(); x.fill();
    x.strokeStyle = d.rim; x.lineWidth = 3;
    x.beginPath();
    for (let px = 0; px <= W; px += 6) { const y = yAt(px) + 1.5; if (px === 0) x.moveTo(px, y); else x.lineTo(px, y); }
    x.stroke();
    ART.hills.push({ c, speed: d.speed, y: minTop, w: W });
  });
}
function bakeClouds() {
  const specs = [
    { w: 300, h: 150, puffs: [[60, 98, 40], [110, 76, 52], [170, 82, 56], [226, 100, 40], [150, 104, 50]] },
    { w: 220, h: 120, puffs: [[48, 80, 32], [90, 60, 40], [138, 66, 42], [176, 82, 30], [110, 84, 38]] },
    { w: 380, h: 170, puffs: [[70, 118, 44], [130, 90, 58], [200, 78, 62], [270, 94, 56], [320, 120, 40], [200, 120, 56]] },
  ];
  for (const s of specs) {
    const c = makeCanvas(s.w * 1.5, s.h * 1.5);
    const x = c.getContext('2d');
    x.scale(1.5, 1.5);
    for (const [cx, cy, r] of s.puffs) {                     // soft shaded underside
      const g = x.createRadialGradient(cx, cy + r * 0.25, r * 0.1, cx, cy + r * 0.25, r);
      g.addColorStop(0, 'rgba(206,224,244,.9)'); g.addColorStop(1, 'rgba(206,224,244,0)');
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy + r * 0.25, r, 0, TAU); x.fill();
    }
    for (const [cx, cy, r] of s.puffs) {
      const g = x.createRadialGradient(cx - r * 0.2, cy - r * 0.3, r * 0.1, cx, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.72, 'rgba(255,255,255,.96)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill();
    }
    ART.clouds.push({ c, w: s.w, h: s.h });
  }
}
function bakeSun() {
  const S = 360, c = makeCanvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S / 2, S / 2, 6, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,252,220,1)'); g.addColorStop(0.18, 'rgba(255,244,170,.95)'); g.addColorStop(0.3, 'rgba(255,236,150,.35)'); g.addColorStop(1, 'rgba(255,236,150,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  ART.sun = c;
}
function bakeGround() {
  const top = ART.groundTop;                       // blades poke above the grass line
  const H = VH - GROUND + top;
  ART.groundH = H;
  const c = makeCanvas(TILE_W * BAKE, H * BAKE), x = c.getContext('2d');
  x.scale(BAKE, BAKE);
  const rnd = seeded(77);
  // dirt
  let g = x.createLinearGradient(0, top + 22, 0, H);
  g.addColorStop(0, '#9a6a3c'); g.addColorStop(1, '#6e4524');
  x.fillStyle = g; x.fillRect(0, top + 20, TILE_W, H);
  for (let i = 0; i < 34; i++) {                   // pebbles + specks
    const px = rnd() * TILE_W, py = top + 34 + rnd() * (H - top - 36), r = 1.5 + rnd() * 3;
    x.fillStyle = rnd() < 0.5 ? 'rgba(60,35,15,.45)' : 'rgba(210,170,120,.4)';
    x.beginPath(); x.ellipse(px, py, r * 1.3, r, 0, 0, TAU); x.fill();
  }
  // grass body
  g = x.createLinearGradient(0, top, 0, top + 28);
  g.addColorStop(0, '#7fe06a'); g.addColorStop(0.55, '#4fc24f'); g.addColorStop(1, '#2f9a3f');
  x.fillStyle = g; x.fillRect(0, top, TILE_W, 26);
  // scalloped lower edge
  x.fillStyle = '#2f9a3f';
  for (let px = 0; px < TILE_W; px += 16) { x.beginPath(); x.arc(px + 8, top + 25, 9, 0, Math.PI); x.fill(); }
  x.fillStyle = 'rgba(0,0,0,.14)';
  for (let px = 0; px < TILE_W; px += 16) { x.beginPath(); x.arc(px + 8, top + 31, 8, 0, Math.PI); x.fill(); }
  // blades (wrap around tile edges)
  const blade = (px, h, w, col) => {
    for (const off of [-TILE_W, 0, TILE_W]) {
      const bx = px + off;
      x.fillStyle = col;
      x.beginPath(); x.moveTo(bx - w, top + 3); x.quadraticCurveTo(bx - w * 0.2, top - h * 0.5, bx + w * 0.4, top - h); x.quadraticCurveTo(bx + w * 0.7, top - h * 0.4, bx + w, top + 3); x.closePath(); x.fill();
    }
  };
  for (let i = 0; i < 46; i++) blade(rnd() * TILE_W, 7 + rnd() * 9, 2.2 + rnd() * 1.6, ['#5fd35a', '#7fe66d', '#46b74a', '#98f07d'][(rnd() * 4) | 0]);
  // little flowers
  for (let i = 0; i < 6; i++) {
    const px = 10 + rnd() * (TILE_W - 20), py = top + 6 + rnd() * 10;
    x.fillStyle = ['#ffffff', '#ffe066', '#ff9ecb'][i % 3];
    for (let k = 0; k < 5; k++) { x.beginPath(); x.arc(px + Math.cos(k * TAU / 5) * 2.4, py + Math.sin(k * TAU / 5) * 2.4, 1.7, 0, TAU); x.fill(); }
    x.fillStyle = '#e8a010'; x.beginPath(); x.arc(px, py, 1.3, 0, TAU); x.fill();
  }
  // top highlight
  x.fillStyle = 'rgba(255,255,255,.28)'; x.fillRect(0, top + 1, TILE_W, 2);
  ART.ground = c;
}
function bakeOrb() {                               // boss projectile with "-1"
  const S = 96, c = makeCanvas(S, S), x = c.getContext('2d');
  let g = x.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,120,120,.95)'); g.addColorStop(0.45, 'rgba(255,60,80,.55)'); g.addColorStop(1, 'rgba(255,40,80,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  g = x.createRadialGradient(S / 2 - 6, S / 2 - 8, 2, S / 2, S / 2, 26);
  g.addColorStop(0, '#ff9a9a'); g.addColorStop(0.6, '#e5243b'); g.addColorStop(1, '#8c0f26');
  x.fillStyle = g; x.beginPath(); x.arc(S / 2, S / 2, 26, 0, TAU); x.fill();
  x.lineWidth = 3; x.strokeStyle = '#fff'; x.stroke();
  x.font = '900 28px "Arial Black", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 5; x.strokeStyle = '#6a0a1c'; x.strokeText('-1', S / 2, S / 2 + 2);
  x.fillStyle = '#fff'; x.fillText('-1', S / 2, S / 2 + 2);
  ART.orb = c;
}
function bakeHudFrame(face) {                      // pixel-art frame around the face crop
  const S = 76, P = 7, T = S + P * 2;
  const c = makeCanvas(T, T), x = c.getContext('2d');
  x.fillStyle = '#17204e'; x.fillRect(0, 0, T, T);                     // outer
  x.fillStyle = '#ffd34d'; x.fillRect(2, 2, T - 4, T - 4);              // gold line
  x.fillStyle = '#2a3a82'; x.fillRect(4, 4, T - 8, T - 8);              // inner
  x.drawImage(face, P, P, S, S);
  x.fillStyle = 'rgba(255,255,255,.35)'; x.fillRect(P, P, S, 2);       // gloss
  x.fillStyle = '#79c7f0';                                              // chipped corners
  for (const [cx, cy] of [[0, 0], [T - 3, 0], [0, T - 3], [T - 3, T - 3]]) x.fillRect(cx, cy, 3, 3);
  return c;
}

/* ------------------------------------------------------------------ */
/* LOADING / BOOT                                                     */
/* ------------------------------------------------------------------ */
function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('Could not load ' + src));
    im.src = src;
  });
}
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
function setLoading(p, msg) {
  $('#loader-fill').style.width = Math.round(p * 100) + '%';
  if (msg) $('#loader-text').textContent = msg;
}

async function boot() {
  try {
    setLoading(0.05, 'Loading images...');
    const all = [...HEROES.map((h) => loadImage(h.src)), loadImage(PHOTOS.enemy), loadImage(PHOTOS.boss), loadImage(PHOTOS.bossDefeated)];
    const imgs = await Promise.all(all);
    setLoading(0.3, 'Removing backgrounds...');
    await nextFrame();

    // --- heroes ---
    for (let i = 0; i < HEROES.length; i++) {
      const h = HEROES[i], img = imgs[i];
      const sb = h.shadowFix ? 0.42 : 0;
      const portrait = cutSprite(img, h.portrait, { mode: 'white', shadowBand: h.shadowFix ? 0.38 : 0 });
      h.selectC = resizeToHeight(portrait, Math.min(520, portrait.height));
      h.frames = h.minis.map((r) => cutSprite(img, r, { mode: 'white', shadowBand: sb }));
      h.spriteScale = HERO_H / h.frames[0].height;
      h.face = squareFace(img, h.face, 152);
      h.hud = bakeHudFrame(h.face);
      setLoading(0.3 + 0.1 * (i + 1), 'Preparing ' + h.name + '...');
      await nextFrame();
    }
    // --- enemy + boss photos ---
    const [iEnemy, iBoss, iDown] = imgs.slice(HEROES.length);
    const enemy = cutSprite(iEnemy, [0, 0, iEnemy.width, iEnemy.height], { mode: 'black', feather: true });
    ART.enemy = resizeToHeight(enemy, ENEMY_H * BAKE); ART.enemyFlash = makeFlash(ART.enemy);
    setLoading(0.78, 'Preparing the boss...');
    await nextFrame();
    const boss = cutSprite(iBoss, [0, 0, iBoss.width, iBoss.height], { mode: 'black', feather: true });
    ART.boss = resizeToHeight(boss, BOSS_H * BAKE);
    fadeBottom(ART.boss, 0.16);                      // the photo is a waist-up cut-out: fade it so he floats
    ART.bossFlash = makeFlash(ART.boss);
    const down = cutSprite(iDown, [0, 0, iDown.width, iDown.height], { mode: 'black', feather: true });
    ART.bossDown = resizeToHeight(down, BOSS_H * 0.9 * BAKE); ART.bossDownFlash = makeFlash(ART.bossDown);

    setLoading(0.9, 'Painting the world...');
    await nextFrame();
    bakeHills(); bakeClouds(); bakeSun(); bakeGround(); bakeOrb();
    buildSelectCards();
    initClouds();

    setLoading(1, 'Ready!');
    await nextFrame();
    G.state = 'menu';
    showScreen('start');
  } catch (err) {
    console.error(err);
    const t = $('#loader-text');
    t.classList.add('error');
    const taint = /security|tainted|insecure/i.test(String(err && (err.name + ' ' + err.message)));
    t.textContent = taint
      ? 'Browsers block pixel access for files opened from disk. Run "npm start" and open http://localhost:8080 (the Android app is not affected).'
      : 'Error: ' + (err && err.message ? err.message : err);
  }
}

/* ------------------------------------------------------------------ */
/* GAME STATE                                                         */
/* ------------------------------------------------------------------ */
const G = {
  state: 'loading',     // loading | menu | select | play | victory
  phase: 'regular',     // regular | boss | won
  hero: null, heroIdx: 0,
  marks: 0, marksPulse: 0,
  camX: 0, t: 0,
  enemies: [], projs: [], boss: null,
  skyShift: 0, hitstop: 0, shake: 0, spawnT: 1, swing: 0,
  bannerT: 0, hintT: 0, arenaCam: 0, victoryT: 0, controlsOn: false,
};
const P = { x: 0, y: GROUND, px: 0, py: GROUND, vx: 0, vy: 0, face: 1, onGround: true, coyote: 0, jumpBuf: 0, atk: 0, atkCd: 0, inv: 0, hurtT: 0, anim: 0, dustT: 0, w: 40, h: 108 };
const parts = [], pops = [];
const MAXP = 240;
let clouds = [];

function initClouds() {
  clouds = [];
  const rnd = seeded(5);
  for (let i = 0; i < 9; i++) clouds.push({ x: rnd() * 2000, y: 20 + rnd() * 190, s: 0.55 + rnd() * 0.75, type: (rnd() * 3) | 0, drift: 4 + rnd() * 9, par: 0.05 + rnd() * 0.06 });
}

/* ---------------------------- platforms --------------------------- */
const CHUNK = 700;
function platformsInRange(x0, x1) {
  const out = [];
  for (let ci = Math.floor(x0 / CHUNK) - 1; ci <= Math.floor(x1 / CHUNK) + 1; ci++) {
    const r = hash(ci * 31 + 7);
    const n = r < 0.25 ? 0 : r < 0.7 ? 1 : 2;
    for (let j = 0; j < n; j++) {
      const base = ci * CHUNK + (j === 0 ? 40 + hash(ci * 13 + 1) * 230 : 400 + hash(ci * 13 + 2) * 200);
      const w = 130 + hash(ci * 17 + j * 5 + 3) * 110;
      const y = GROUND - 98 - hash(ci * 19 + j * 7 + 4) * 56;
      if (Math.abs(base + w / 2) < 160 && ci === 0) continue;       // keep the spawn point clear
      out.push({ x: base, y, w, h: 34 });
    }
  }
  return out;
}

/* ---------------------------- particles --------------------------- */
function addP(p) { if (parts.length < MAXP) parts.push(p); }
function dust(x, y, n = 4, spread = 1, col = '255,255,238') {
  for (let i = 0; i < n; i++) addP({ k: 'dust', x: x + rand(-9, 9), y: y - rand(0, 4), vx: rand(-70, 70) * spread, vy: rand(-80, -14), life: rand(0.28, 0.5), t: 0, r: rand(4, 8), col });
}
function sparks(x, y, n = 7, col = '255,230,120') {
  for (let i = 0; i < n; i++) addP({ k: 'spark', x, y, a: rand(0, TAU), len: rand(14, 28), life: 0.24, t: 0, col });
}
function confetti(x, y, n) {
  const cols = ['#ffd34d', '#ff6b8a', '#6bd6ff', '#8dff7a', '#ffffff', '#c58bff'];
  for (let i = 0; i < n; i++) addP({ k: 'conf', x, y, vx: rand(-300, 300), vy: rand(-560, -160), rot: rand(0, TAU), vr: rand(-10, 10), life: rand(0.9, 1.6), t: 0, s: rand(5, 10), col: cols[(Math.random() * cols.length) | 0] });
}
function ring(x, y, col = '255,255,255', r1 = 70, life = 0.4) { addP({ k: 'ring', x, y, life, t: 0, r1, col }); }
function ghost(flashC, x, y, h, flip) { addP({ k: 'ghost', c: flashC, x, y, h, flip, life: 0.34, t: 0 }); }
function popText(x, y, text, col = '#ffe066', size = 30) { pops.push({ x, y, text, col, size, t: 0, life: 0.95 }); if (pops.length > 30) pops.shift(); }

function updateParticles(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.t += dt;
    if (p.t >= p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    if (p.k === 'dust') { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.92; p.vy *= 0.94; p.r += dt * 14; }
    else if (p.k === 'conf') { p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.99; p.rot += p.vr * dt; }
  }
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt;
    if (p.t >= p.life) pops.splice(i, 1);
  }
}
function drawParticles() {
  for (const p of parts) {
    const k = p.t / p.life;
    if (p.k === 'dust') {
      ctx.fillStyle = `rgba(${p.col},${(1 - k) * 0.55})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
    } else if (p.k === 'spark') {
      const l0 = p.len * (0.3 + k * 0.7), l1 = p.len * (0.6 + k);
      ctx.strokeStyle = `rgba(${p.col},${1 - k})`; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x + Math.cos(p.a) * l0, p.y + Math.sin(p.a) * l0); ctx.lineTo(p.x + Math.cos(p.a) * l1, p.y + Math.sin(p.a) * l1); ctx.stroke();
    } else if (p.k === 'conf') {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, (1 - k) * 2);
      ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    } else if (p.k === 'ring') {
      const r = p.r1 * (1 - Math.pow(1 - k, 3));
      ctx.strokeStyle = `rgba(${p.col},${1 - k})`; ctx.lineWidth = 5 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
    } else if (p.k === 'ghost') {
      const sc = 1 + k * 0.4;
      ctx.save(); ctx.globalAlpha = 1 - k; ctx.translate(p.x, p.y); if (p.flip) ctx.scale(-1, 1); ctx.scale(sc, sc);
      const w = p.c.width * p.h / p.c.height; ctx.drawImage(p.c, -w / 2, -p.h, w, p.h); ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}
function outlineText(str, x, y, size, fill, stroke = '#1d2b6b', lw = 5, align = 'center') {
  ctx.font = `900 ${size}px "Arial Black", "Trebuchet MS", system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.strokeText(str, x, y);
  ctx.fillStyle = fill; ctx.fillText(str, x, y);
}
function drawPops() {
  for (const p of pops) {
    const k = p.t / p.life, sc = k < 0.15 ? 0.6 + k / 0.15 * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.4);
    ctx.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
    outlineText(p.text, p.x, p.y - k * 56, p.size * sc, p.col, '#2a1740', 6);
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------------------------------------------ */
/* INPUT                                                              */
/* ------------------------------------------------------------------ */
const keys = new Set();
const held = { left: new Set(), right: new Set(), jump: new Set(), attack: new Set() };
let mouseAtk = false;
const prevIn = { jump: false, attack: false };
// A tap can start and end between two frames (long frame on a slow phone). Latch the press so it is never lost.
const edge = { jump: false, attack: false };
const JUMP_CODES = new Set(['ArrowUp', 'KeyW', 'Space']);
const ATK_CODES = new Set(['KeyJ', 'KeyZ']);
const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyA', 'KeyD', 'KeyW', 'KeyJ', 'KeyZ']);
window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  if (!e.repeat) { if (JUMP_CODES.has(e.code)) edge.jump = true; if (ATK_CODES.has(e.code)) edge.attack = true; }
  keys.add(e.code);
}, { passive: false });
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); mouseAtk = false; for (const k in held) held[k].clear(); syncButtons(); });
window.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
// first touch/click anywhere unlocks audio
['pointerdown', 'touchstart', 'mousedown'].forEach((ev) => window.addEventListener(ev, unlockAudio, { passive: true }));
// block pull-to-refresh / scroll / pinch on touch devices
['touchmove', 'touchstart'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); if (ev === 'touchmove') e.preventDefault(); }, { passive: false }));

function syncButtons() {
  for (const el of controlsEl.querySelectorAll('button')) el.classList.toggle('down', held[el.dataset.k].size > 0);
}
controlsEl.querySelectorAll('button').forEach((el) => {
  const k = el.dataset.k;
  const down = (e) => { e.preventDefault(); e.stopPropagation(); if (k === 'jump') edge.jump = true; else if (k === 'attack') edge.attack = true; held[k].add(e.pointerId); try { el.setPointerCapture(e.pointerId); } catch (_) {} syncButtons(); };
  const up = (e) => { held[k].delete(e.pointerId); syncButtons(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
});
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) { mouseAtk = true; edge.attack = true; e.preventDefault(); } });
window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') mouseAtk = false; });

function readInput() {
  const left = keys.has('ArrowLeft') || keys.has('KeyA') || held.left.size > 0;
  const right = keys.has('ArrowRight') || keys.has('KeyD') || held.right.size > 0;
  const jump = keys.has('ArrowUp') || keys.has('KeyW') || keys.has('Space') || held.jump.size > 0 || edge.jump;
  const atk = keys.has('KeyJ') || keys.has('KeyZ') || held.attack.size > 0 || mouseAtk || edge.attack;
  edge.jump = edge.attack = false;
  const out = { left, right, jump, atk, jp: jump && !prevIn.jump, ap: atk && !prevIn.attack };
  prevIn.jump = jump; prevIn.attack = atk;
  return out;
}

/* ------------------------------------------------------------------ */
/* UI: select cards, buttons                                          */
/* ------------------------------------------------------------------ */
function buildSelectCards() {
  const wrap = $('#cards');
  wrap.innerHTML = '';
  HEROES.forEach((h, i) => {
    const card = document.createElement('button');
    card.className = 'card';
    card.setAttribute('aria-label', 'Play as ' + h.name);
    const cv = h.selectC;
    card.appendChild(cv);
    const nm = document.createElement('div');
    nm.className = 'name'; nm.textContent = h.name;
    card.appendChild(nm);
    card.addEventListener('click', () => {
      if (G.state !== 'select' || card.dataset.locked) return;
      unlockAudio(); SFX.click();
      wrap.querySelectorAll('.card').forEach((c) => c.classList.remove('sel'));
      card.classList.add('sel');
      wrap.dataset.locked = '1';
      setTimeout(() => { delete wrap.dataset.locked; startGame(i); }, 420);
    });
    wrap.appendChild(card);
  });
}
$('#btn-start').addEventListener('click', () => {
  unlockAudio(); SFX.click();
  G.state = 'select';
  $('#cards').querySelectorAll('.card').forEach((c) => c.classList.remove('sel'));
  showScreen('select');
});
$('#btn-again').addEventListener('click', () => { unlockAudio(); SFX.click(); startGame(G.heroIdx); });
$('#btn-change').addEventListener('click', () => {
  unlockAudio(); SFX.click();
  G.state = 'select'; controlsEl.classList.remove('show');
  $('#cards').querySelectorAll('.card').forEach((c) => c.classList.remove('sel'));
  showScreen('select');
});

/* ------------------------------------------------------------------ */
/* GAME FLOW                                                          */
/* ------------------------------------------------------------------ */
function startGame(idx) {
  G.heroIdx = idx; G.hero = HEROES[idx];
  G.state = 'play'; G.phase = 'regular';
  G.marks = 0; G.marksPulse = 0; G.enemies.length = 0; G.projs.length = 0; G.boss = null;
  parts.length = 0; pops.length = 0;
  G.skyShift = 0; G.hitstop = 0; G.shake = 0; G.spawnT = 0.9; G.swing = 0; G.bannerT = 0; G.hintT = 6; G.victoryT = 0;
  Object.assign(P, { x: 0, y: GROUND, px: 0, py: GROUND, vx: 0, vy: 0, face: 1, onGround: true, coyote: 0, jumpBuf: 0, atk: 0, atkCd: 0, inv: 0, hurtT: 0, anim: 0, dustT: 0 });
  G.camX = P.x - view.W * 0.38;
  prevIn.jump = prevIn.attack = false; edge.jump = edge.attack = false;
  showScreen(null);
  const showTouch = isTouchDevice;
  controlsEl.classList.toggle('show', showTouch);
  G.controlsOn = true;
}
function setMarks(n) {
  const v = clamp(n, 0, WIN_MARKS);
  if (v !== G.marks) G.marksPulse = 1;
  G.marks = v;
}
function awardMark(x, y) {
  if (G.phase === 'regular') {
    setMarks(G.marks + 1);
    popText(x, y, '+1', '#ffe066', 32);
    if (G.marks >= BOSS_MARKS) startBoss();
  } else if (G.phase === 'boss' && G.marks < BOSS_MARKS) {
    setMarks(G.marks + 1);
    popText(x, y, '+1', '#ffe066', 32);
  }
}
function spawnEnemy(forceSide) {
  const front = forceSide ? forceSide > 0 : Math.random() < 0.75;
  const speed = 62 + Math.random() * 38 + Math.min(40, G.marks * 0.4);
  G.enemies.push({
    x: front ? G.camX + view.W + 70 : G.camX - 70, y: GROUND, dir: front ? -1 : 1,
    speed, t: Math.random() * 6, hp: 1, flash: 0, swingHit: -1,
  });
}
function startBoss() {
  G.phase = 'boss';
  G.arenaCam = P.x - view.W * 0.42;
  G.bannerT = 3.2;
  // pop every rival still on screen (no marks awarded)
  for (const e of G.enemies) { ghost(ART.enemyFlash, e.x, e.y, ENEMY_H, e.dir > 0); confetti(e.x, e.y - 60, 6); }
  G.enemies.length = 0;
  G.boss = {
    x: G.arenaCam + view.W + 120, y: GROUND, vx: 0, vy: 0, hp: BOSS_MAX_HP, hpLag: BOSS_MAX_HP,
    state: 'enter', t: 0, face: -1, onGround: true, shootT: 1.4, leapT: 3.5, moveT: 0, moveDir: 1,
    hurtT: 0, flash: 0, defeatT: 0, w: 96, h: 176,
  };
  G.spawnT = 6;
  SFX.bossIn();
}
function winGame() {
  const B = G.boss;
  B.state = 'defeated'; B.defeatT = 0; B.vy = -560; B.vx = (B.x < P.x ? -1 : 1) * 150; B.onGround = false; B.flash = 0.25;
  G.phase = 'won';
  setMarks(WIN_MARKS);
  popText(B.x, B.y - 200, '+1', '#ffe066', 40);
  popText(P.x, P.y - 150, '100/100', '#7dff8a', 34);
  confetti(B.x, B.y - 100, 90); confetti(P.x, P.y - 100, 40);
  ring(B.x, B.y - 90, '255,230,120', 160, 0.7); ring(B.x, B.y - 90, '255,255,255', 110, 0.5);
  G.shake = 14; G.hitstop = 0.12;
  for (const o of G.projs) sparks(o.x, o.y, 6, '255,120,140');
  G.projs.length = 0;
  for (const e of G.enemies) { ghost(ART.enemyFlash, e.x, e.y, ENEMY_H, e.dir > 0); confetti(e.x, e.y - 60, 8); }   // clear the stage for the finale
  G.enemies.length = 0;
  SFX.win();
}
function hurtPlayer(srcX, penalty, strong = 1) {
  if (P.inv > 0) return;
  if (penalty > 0 && G.marks > 0) { setMarks(G.marks - penalty); popText(P.x, P.y - 130, '-' + penalty, '#ff5a6e', 34); }
  P.inv = 1.15; P.hurtT = 0.26;
  P.vx = (P.x < srcX ? -1 : 1) * 340 * strong; P.vy = -360; P.onGround = false;
  G.shake = Math.max(G.shake, 7);
  sparks(P.x, P.y - 70, 8, '255,120,120');
  SFX.hurt();
}
function killEnemy(e, stomp) {
  const i = G.enemies.indexOf(e);
  if (i >= 0) G.enemies.splice(i, 1);
  ghost(ART.enemyFlash, e.x, e.y, ENEMY_H, e.dir > 0);
  confetti(e.x, e.y - 60, 12);
  sparks(e.x, e.y - 60, 8);
  ring(e.x, e.y - 55, '255,244,160', 60, 0.35);
  G.hitstop = 0.05;
  stomp ? SFX.stomp() : SFX.pop();
  awardMark(e.x, e.y - 125);
}
function damageBoss(n, srcStomp) {
  const B = G.boss;
  if (!B || B.hurtT > 0 || B.state === 'defeated' || B.state === 'enter') return false;
  B.hp = Math.max(0, B.hp - n); B.hurtT = 0.55; B.flash = 0.22;
  sparks(B.x, B.y - 110, 12, '255,240,170'); ring(B.x, B.y - 100, '255,255,255', 80, 0.3);
  popText(B.x, B.y - 205, '-' + n, '#ffffff', 28);
  G.shake = Math.max(G.shake, 9); G.hitstop = 0.07;
  SFX.bossHit();
  B.vx = (B.x < P.x ? -1 : 1) * 120;
  if (B.hp <= 0) winGame();
  return true;
}

/* ------------------------------------------------------------------ */
/* UPDATE                                                             */
/* ------------------------------------------------------------------ */
function overlap(a, b) { return a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0; }
const playerBox = () => ({ x0: P.x - 18, x1: P.x + 18, y0: P.y - P.h, y1: P.y });
const enemyBox = (e) => ({ x0: e.x - 28, x1: e.x + 28, y0: e.y - 96, y1: e.y });
const bossBox = (b) => ({ x0: b.x - 46, x1: b.x + 46, y0: b.y - b.h, y1: b.y });
// keep the fight clear of the on-screen buttons on touch devices
const BOSS_PAD = () => (isTouchDevice ? 280 : 90);
const PLAYER_PAD = () => (isTouchDevice ? 190 : 34);
const BOSS_HOVER = 16;

function updatePlayer(dt, inp, canControl) {
  P.px = P.x; P.py = P.y;
  const dir = canControl ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
  const target = dir * MOVE_SPEED * (P.atk > 0 ? 0.55 : 1);
  if (P.hurtT <= 0) {
    const accel = dir !== 0 ? (P.onGround ? 3000 : 2000) : (P.onGround ? 3400 : 700);
    P.vx = P.vx < target ? Math.min(target, P.vx + accel * dt) : Math.max(target, P.vx - accel * dt);
    if (dir !== 0) P.face = dir;
  } else P.hurtT -= dt;
  if (canControl && inp.jp) P.jumpBuf = 0.12; else P.jumpBuf = Math.max(0, P.jumpBuf - dt);
  P.coyote = P.onGround ? 0.1 : Math.max(0, P.coyote - dt);
  if (P.jumpBuf > 0 && P.coyote > 0) {
    P.vy = -JUMP_V; P.onGround = false; P.coyote = 0; P.jumpBuf = 0;
    dust(P.x, P.y, 6, 1.2); SFX.jump();
  }
  const rising = P.vy < 0;
  P.vy += GRAV * dt * (rising && !(canControl && inp.jump) ? 2.4 : 1);   // variable jump height
  P.vy = Math.min(P.vy, 1500);
  P.x += P.vx * dt; P.y += P.vy * dt;
  // ground + one-way platforms
  const wasAir = !P.onGround, preVy = P.vy;
  P.onGround = false;
  if (P.y >= GROUND) { P.y = GROUND; P.vy = 0; P.onGround = true; }
  else if (P.vy >= 0) {
    for (const pl of platformsInRange(P.x - 40, P.x + 40)) {
      if (P.x + 16 > pl.x && P.x - 16 < pl.x + pl.w && P.py <= pl.y + 6 && P.y >= pl.y) { P.y = pl.y; P.vy = 0; P.onGround = true; break; }
    }
  }
  if (P.onGround && wasAir && preVy > 380) { dust(P.x, P.y, 7, 1.4); }
  // running dust
  if (P.onGround && Math.abs(P.vx) > 120) { P.dustT -= dt; if (P.dustT <= 0) { dust(P.x - Math.sign(P.vx) * 14, P.y, 2, 0.6); P.dustT = 0.1; } }
  if (Math.abs(P.vx) > 20 && P.onGround) P.anim += dt * (Math.abs(P.vx) / MOVE_SPEED) * 1.9; else if (P.onGround) P.anim = 0;
  // attack
  P.atk = Math.max(0, P.atk - dt); P.atkCd = Math.max(0, P.atkCd - dt); P.inv = Math.max(0, P.inv - dt);
  if (canControl && inp.ap && P.atkCd <= 0) { P.atk = 0.3; P.atkCd = 0.36; G.swing++; SFX.punch(); }
  // boss arena walls
  if (G.phase !== 'regular') {
    P.x = clamp(P.x, G.arenaCam + 34, G.arenaCam + view.W - PLAYER_PAD());
  }
}
function punchRect() {
  const f = P.face;
  const xa = P.x + f * 8, xb = P.x + f * 92;
  return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: P.y - 108, y1: P.y - 6 };
}
function updateEnemies(dt) {
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i];
    e.t += dt;
    const dx = P.x - e.x;
    e.dir = dx < 0 ? -1 : 1;
    if (Math.abs(dx) > 10) e.x += e.dir * e.speed * dt;
    if (Math.abs(e.x - P.x) > 1500) { G.enemies.splice(i, 1); continue; }
  }
}
function updateBoss(dt) {
  const B = G.boss;
  if (!B) return;
  B.t += dt; B.hurtT = Math.max(0, B.hurtT - dt); B.flash = Math.max(0, B.flash - dt);
  B.hpLag += (B.hp - B.hpLag) * (1 - Math.exp(-3 * dt));
  if (B.state === 'defeated') {
    B.defeatT += dt;
    B.vy += GRAV * dt; B.y += B.vy * dt; B.x += B.vx * dt; B.vx *= 0.985;
    if (B.y >= GROUND) { if (!B.onGround) { dust(B.x, GROUND, 14, 1.8); G.shake = Math.max(G.shake, 8); } B.y = GROUND; B.vy = 0; B.vx *= 0.8; B.onGround = true; }
    B.x = clamp(B.x, G.arenaCam + 60, G.arenaCam + view.W - 60);
    if (B.defeatT > 0.4 && B.defeatT < 1.6 && Math.random() < 0.25) confetti(B.x, B.y - 120, 4);
    if (B.defeatT > 2.4 && G.state === 'play') {
      G.state = 'victory'; controlsEl.classList.remove('show'); showScreen('victory');
    }
    return;
  }
  B.face = P.x < B.x ? -1 : 1;
  if (B.state === 'enter') {
    B.x -= 280 * dt;
    if (B.x <= G.arenaCam + view.W - BOSS_PAD() - 30) { B.state = 'fight'; B.shootT = 1.0; }
    return;
  }
  const phase2 = B.hp <= BOSS_MAX_HP / 2;
  // gravity (boss leaps)
  B.vy += GRAV * 0.8 * dt; B.y += B.vy * dt; B.x += B.vx * dt;
  if (B.y >= GROUND) {
    if (!B.onGround && B.vy > 300) { dust(B.x, GROUND, 12, 1.8); ring(B.x, GROUND - 6, '255,255,255', 120, 0.45); G.shake = Math.max(G.shake, 6); }
    B.y = GROUND; B.vy = 0; B.onGround = true; B.vx *= 0.8;
  } else B.onGround = false;
  // movement: strafe around, keep a threatening distance
  if (B.onGround) {
    B.moveT -= dt;
    if (B.moveT <= 0) { B.moveT = rand(0.9, 1.8); B.moveDir = Math.random() < 0.5 ? -1 : 1; }
    const dist = Math.abs(P.x - B.x);
    let want = B.moveDir * 90;
    if (dist < 230) want = -B.face * 140;           // back off when crowded
    else if (dist > 520) want = B.face * 130;       // close the gap
    B.vx += (want - B.vx) * (1 - Math.exp(-4 * dt));
    B.leapT -= dt;
    if (B.leapT <= 0) {
      B.leapT = phase2 ? rand(2.2, 3.2) : rand(3.4, 4.6);
      B.vy = -900; B.vx = clamp((P.x - B.x) * 1.0, -420, 420); B.onGround = false;
      dust(B.x, GROUND, 8, 1.4);
    }
  }
  B.x = clamp(B.x, G.arenaCam + 70, G.arenaCam + view.W - BOSS_PAD());
  // shooting
  B.shootT -= dt;
  if (B.shootT <= 0) {
    B.shootT = phase2 ? rand(0.85, 1.25) : rand(1.3, 1.9);
    const mx = B.x + B.face * 48, my = B.y - 125;
    const aim = Math.atan2((P.y - 62) - my, P.x - mx);
    const spd = phase2 ? 380 : 310;
    const shots = phase2 ? [-0.24, 0, 0.24] : [0];
    for (const off of shots) G.projs.push({ x: mx, y: my, vx: Math.cos(aim + off) * spd, vy: Math.sin(aim + off) * spd, t: 0 });
    sparks(mx, my, 6, '255,120,140'); SFX.shoot();
  }
}
function updateProjectiles(dt) {
  for (let i = G.projs.length - 1; i >= 0; i--) {
    const o = G.projs[i];
    o.t += dt; o.x += o.vx * dt; o.y += o.vy * dt;
    const outside = o.x < G.arenaCam - 120 || o.x > G.arenaCam + view.W + 120 || o.y > GROUND + 40 || o.y < -80 || o.t > 6;
    if (outside) { G.projs.splice(i, 1); continue; }
    // punch deflects orbs
    if (P.atk > 0.05 && P.atk < 0.26) {
      const r = punchRect();
      if (o.x > r.x0 - 14 && o.x < r.x1 + 14 && o.y > r.y0 - 10 && o.y < r.y1 + 10) {
        sparks(o.x, o.y, 9, '255,200,200'); popText(o.x, o.y - 20, 'BLOCK', '#ffffff', 20); SFX.pop();
        G.projs.splice(i, 1); continue;
      }
    }
    // hit player
    const b = playerBox();
    const cx = clamp(o.x, b.x0, b.x1), cy = clamp(o.y, b.y0, b.y1);
    if (P.inv <= 0 && (o.x - cx) ** 2 + (o.y - cy) ** 2 < 20 * 20) {
      G.projs.splice(i, 1);
      sparks(o.x, o.y, 10, '255,110,130');
      hurtPlayer(o.x, 1, 0.55);
      if (G.marks === 0) popText(P.x, P.y - 130, '-1', '#ff5a6e', 34);
    }
  }
}

function updateCombat() {
  const pb = playerBox();
  const hitWindow = P.atk > 0.05 && P.atk < 0.26;
  const pr = hitWindow ? punchRect() : null;
  // rivals
  for (let i = G.enemies.length - 1; i >= 0; i--) {
    const e = G.enemies[i], eb = enemyBox(e);
    if (pr && e.swingHit !== G.swing && overlap(pr, eb)) { e.swingHit = G.swing; killEnemy(e, false); continue; }
    if (overlap(pb, eb)) {
      const stomp = P.vy > 120 && P.py <= eb.y0 + 26;
      if (stomp) { P.vy = -620; P.onGround = false; killEnemy(e, true); dust(e.x, e.y - 90, 5, 1); continue; }
      if (P.inv <= 0) hurtPlayer(e.x, CONTACT_PENALTY);
    }
  }
  // boss
  const B = G.boss;
  if (B && B.state !== 'defeated' && B.state !== 'enter') {
    const bb = bossBox(B);
    if (pr && overlap(pr, bb)) damageBoss(1, false);
    if (overlap(pb, bb)) {
      const stomp = P.vy > 120 && P.py <= bb.y0 + 40;
      if (stomp) { if (damageBoss(2, true)) { P.vy = -700; P.onGround = false; } else { P.vy = -520; P.onGround = false; } }
      else if (P.inv <= 0) hurtPlayer(B.x, CONTACT_PENALTY, 1.2);
    }
  }
}
function updateSpawns(dt) {
  G.spawnT -= dt;
  if (G.phase === 'regular') {
    const cap = Math.min(8, 3 + Math.floor(G.marks / 18));
    if (G.spawnT <= 0 && G.enemies.length < cap) {
      spawnEnemy();
      G.spawnT = Math.max(0.5, 1.5 - G.marks * 0.0095) * rand(0.75, 1.25);
    }
  } else if (G.phase === 'boss' && G.boss && G.boss.state === 'fight') {
    // a few rivals trickle in so lost marks can be recovered
    if (G.spawnT <= 0 && G.enemies.length < 2 && G.marks < BOSS_MARKS) { spawnEnemy(); G.spawnT = 5.5; }
  }
}
function updateCamera(dt) {
  let target;
  if (G.phase === 'regular') target = P.x - view.W * 0.38 + P.face * 40;
  else target = G.arenaCam;
  G.camX += (target - G.camX) * (1 - Math.exp(-(G.phase === 'regular' ? 5 : 4) * dt));
}

function update(dt) {
  G.t += dt;
  if (G.state === 'menu' || G.state === 'select') {
    G.camX += 70 * dt;
    updateParticles(dt);
    return;
  }
  if (G.state !== 'play' && G.state !== 'victory') return;
  if (G.hitstop > 0) { G.hitstop -= dt; dt *= 0.12; }
  G.marksPulse = Math.max(0, G.marksPulse - dt * 3);
  G.shake = Math.max(0, G.shake - dt * 24);
  G.bannerT = Math.max(0, G.bannerT - dt);
  G.hintT = Math.max(0, G.hintT - dt);
  const inp = readInput();
  const canControl = G.state === 'play' && G.phase !== 'won';
  if (G.phase === 'boss' || G.phase === 'won') G.skyShift = Math.min(1, G.skyShift + dt * (G.phase === 'won' ? -0.0 : 0.45));
  updatePlayer(dt, inp, canControl);
  updateEnemies(dt);
  updateBoss(dt);
  updateProjectiles(dt);
  if (G.phase !== 'won') updateCombat();
  updateSpawns(dt);
  updateCamera(dt);
  updateParticles(dt);
}

/* ------------------------------------------------------------------ */
/* RENDER                                                             */
/* ------------------------------------------------------------------ */
function drawSky() {
  const s = G.skyShift;
  const mix = (a, b) => `rgb(${Math.round(lerp(a[0], b[0], s))},${Math.round(lerp(a[1], b[1], s))},${Math.round(lerp(a[2], b[2], s))})`;
  const g = ctx.createLinearGradient(0, 0, 0, VH);
  g.addColorStop(0, mix([108, 182, 242], [86, 84, 170]));
  g.addColorStop(0.55, mix([178, 224, 250], [226, 150, 150]));
  g.addColorStop(0.85, mix([226, 244, 252], [255, 200, 150]));
  g.addColorStop(1, mix([226, 244, 252], [255, 200, 150]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.W + 1, VH + 1);
  // sun
  const sx = view.W * 0.8, sy = lerp(96, 150, s), sz = 300 + Math.sin(G.t * 0.8) * 6;
  ctx.globalAlpha = 0.95; ctx.drawImage(ART.sun, sx - sz / 2, sy - sz / 2, sz, sz); ctx.globalAlpha = 1;
}
function drawClouds(camX) {
  const span = view.W + 700;
  for (const c of clouds) {
    const cl = ART.clouds[c.type];
    let x = (c.x + G.t * c.drift - camX * c.par) % span; if (x < 0) x += span;
    x -= 350;
    const w = cl.w * c.s, h = cl.h * c.s;
    ctx.globalAlpha = 0.92 - G.skyShift * 0.25;
    ctx.drawImage(cl.c, x, c.y, w, h);
  }
  ctx.globalAlpha = 1;
}
function drawHills(camX) {
  for (const L of ART.hills) {
    let ox = -((camX * L.speed) % L.w); if (ox > 0) ox -= L.w;
    for (let x = ox; x < view.W; x += L.w) ctx.drawImage(L.c, Math.floor(x), L.y, L.w + 1, L.c.height);
  }
  if (G.skyShift > 0) {                                           // subtle dusk tint over the backdrop
    ctx.fillStyle = `rgba(88,50,120,${0.24 * G.skyShift})`;
    ctx.fillRect(0, 0, view.W + 1, VH + 1);
  }
}
function drawGround(camR) {
  const x0 = Math.floor(camR / TILE_W) * TILE_W;
  for (let x = x0; x < camR + view.W + TILE_W; x += TILE_W) ctx.drawImage(ART.ground, x, GROUND - ART.groundTop, TILE_W + 1, ART.groundH);
  if (G.skyShift > 0) { ctx.fillStyle = `rgba(88,50,120,${0.16 * G.skyShift})`; ctx.fillRect(camR, GROUND - ART.groundTop, view.W + 1, ART.groundH); }
}
function drawPlatforms(camR) {
  for (const pl of platformsInRange(camR - 60, camR + view.W + 60)) {
    const { x, y, w, h } = pl;
    let g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#a87442'); g.addColorStop(1, '#6e4524');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y + 6, w, h, 8); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,.14)'; ctx.fillRect(x + 8, y + h - 4, w - 16, 3);
    g = ctx.createLinearGradient(0, y - 4, 0, y + 14);
    g.addColorStop(0, '#86e872'); g.addColorStop(1, '#3fae48');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, 17, 8); ctx.fill();
    ctx.fillStyle = '#2f9a3f';
    for (let px = x + 4; px < x + w - 4; px += 14) { ctx.beginPath(); ctx.arc(px + 4, y + 12, 5, 0, Math.PI); ctx.fill(); }
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x + 2, y - 2, w - 4, 2);
    // drop shadow on the ground beneath
    ctx.fillStyle = 'rgba(0,0,0,.09)';
    ctx.beginPath(); ctx.ellipse(x + w / 2, GROUND + 4, w * 0.42, 6, 0, 0, TAU); ctx.fill();
  }
}
function drawShadow(x, groundY, w, lift) {
  const k = clamp(1 - lift / 320, 0.35, 1);
  ctx.fillStyle = `rgba(0,0,0,${0.24 * k})`;
  ctx.beginPath(); ctx.ellipse(x, groundY + 2, w * 0.5 * k, 7 * k, 0, 0, TAU); ctx.fill();
}
function drawSprite(c, x, feetY, h, flip, sx = 1, sy = 1, rot = 0, alpha = 1) {
  const w = c.width * h / c.height;
  ctx.save();
  ctx.translate(x, feetY);
  if (rot) ctx.rotate(rot);
  if (flip) ctx.scale(-1, 1);
  ctx.scale(sx, sy);
  if (alpha !== 1) ctx.globalAlpha = alpha;
  ctx.drawImage(c, -w / 2, -h, w, h);
  ctx.restore();
}
function platformBelow(x, y) {                // for shadow placement
  let best = GROUND;
  for (const pl of platformsInRange(x - 20, x + 20)) if (x > pl.x && x < pl.x + pl.w && pl.y >= y - 4 && pl.y < best) best = pl.y;
  return best;
}
function heroFrame(hero, vx, onGround, atk, anim) {
  if (atk > 0) return 2;
  if (!onGround) return 1;
  if (Math.abs(vx) > 20) return (Math.floor(anim * 4) % 2 === 0) ? 1 : 0;
  return 0;
}
function drawHero(hero, x, y, face, vx, onGround, atk, anim, t, alpha = 1) {
  const fi = heroFrame(hero, vx, onGround, atk, anim);
  const c = hero.frames[fi];
  const h = c.height * hero.spriteScale;
  let sx = 1, sy = 1, bob = 0, rot = 0;
  if (fi === 0 && Math.abs(vx) <= 20) { sy = 1 + Math.sin(t * 3.2) * 0.012; sx = 1 - Math.sin(t * 3.2) * 0.008; }          // breathing
  if (Math.abs(vx) > 20 && onGround) { bob = -Math.abs(Math.sin(anim * Math.PI * 2)) * 5; rot = clamp(vx / MOVE_SPEED, -1, 1) * 0.05; }
  if (!onGround) { const k = clamp(-P.vy / 900, -0.5, 1); sy = 1 + k * 0.06; sx = 1 - k * 0.04; }
  if (atk > 0) { const k = 1 - atk / 0.3; sx = 1 + Math.sin(k * Math.PI) * 0.1; }
  drawSprite(c, x, y + bob, h, face < 0, sx, sy, rot * face, alpha);
}
function drawEnemy(e) {
  const hop = Math.abs(Math.sin(e.t * 7)) * 9;
  const sq = 1 + Math.sin(e.t * 14) * 0.02;
  // natural orientation of the photo faces LEFT -> flip when walking right
  drawSprite(ART.enemy, e.x, e.y - hop, ENEMY_H, e.dir > 0, 1 / sq, sq, Math.sin(e.t * 7) * 0.025 * e.dir);
}
function drawBoss(B) {
  const flip = B.face > 0;                      // photo faces left
  if (B.state === 'defeated') {
    const h = BOSS_H * 0.9;
    const tilt = Math.min(1, B.defeatT * 2.5) * 0.0;
    drawSprite(ART.bossDown, B.x, B.y, h, flip, 1, 1, tilt);
    if (B.flash > 0) { ctx.globalAlpha = B.flash / 0.25; drawSprite(ART.bossDownFlash, B.x, B.y, h, flip); ctx.globalAlpha = 1; }
    return;
  }
  const bob = (B.state === 'enter' || B.onGround ? Math.sin(B.t * 5) * 4 : 0) - BOSS_HOVER;
  const blink = B.hurtT > 0 && Math.floor(B.hurtT * 24) % 2 === 0;
  drawSprite(ART.boss, B.x, B.y + bob, BOSS_H, flip, 1, 1, Math.sin(B.t * 3) * 0.015 * B.face, blink ? 0.7 : 1);
  if (B.flash > 0) { ctx.globalAlpha = B.flash / 0.22; drawSprite(ART.bossFlash, B.x, B.y + bob, BOSS_H, flip); ctx.globalAlpha = 1; }
}
function drawProjectiles() {
  for (const o of G.projs) {
    const s = 56 + Math.sin(o.t * 14) * 4;
    ctx.drawImage(ART.orb, o.x - s / 2, o.y - s / 2, s, s);
  }
}

function drawHUD() {
  const hero = G.hero;
  const pulse = G.marksPulse;
  // portrait frame
  const fx = 12, fy = 10, fs = 90;
  ctx.drawImage(hero.hud, fx, fy, fs, fs);
  // marks counter + bar
  const tx = fx + fs + 14;
  ctx.font = '900 24px "Arial Black", system-ui, sans-serif';
  const txt = `Marks: ${G.marks} / ${WIN_MARKS}`;
  ctx.save();
  ctx.translate(tx, fy + 22); const sc = 1 + pulse * 0.22; ctx.scale(sc, sc);
  outlineText(txt, 0, 0, 24, pulse > 0.2 ? '#fff6a8' : '#ffffff', '#17204e', 6, 'left');
  ctx.restore();
  const bx = tx, by = fy + 42, bw = 230, bh = 20;
  ctx.fillStyle = '#17204e'; ctx.beginPath(); ctx.roundRect(bx - 3, by - 3, bw + 6, bh + 6, 8); ctx.fill();
  ctx.fillStyle = '#35427e'; ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 6); ctx.fill();
  const frac = G.marks / WIN_MARKS;
  if (frac > 0) {
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    if (G.marks >= BOSS_MARKS) { g.addColorStop(0, '#ffe98a'); g.addColorStop(1, '#ffb52e'); }
    else { g.addColorStop(0, '#a2ff8d'); g.addColorStop(1, '#3fbf4b'); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(bx, by, Math.max(10, bw * frac), bh, 6); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(bx + 4, by + 3, Math.max(0, bw * frac - 8), 3);
  }
  ctx.fillStyle = 'rgba(23,32,78,.55)';                           // tick marks every 10
  for (let i = 1; i < 10; i++) ctx.fillRect(bx + bw * i / 10 - 1, by + 2, 2, bh - 4);
  if (G.marks === BOSS_MARKS && G.phase === 'boss' && Math.floor(G.t * 4) % 2 === 0) {
    ctx.strokeStyle = '#ffe066'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(bx - 2, by - 2, bw + 4, bh + 4, 7); ctx.stroke();
  }
  // boss bar
  const B = G.boss;
  if (B && G.phase !== 'regular') {
    const x = 372, w = view.W - x - 64, y = 42;      // sits to the right of the Marks counter, left of the mute button
    outlineText('SALAR DEV', x + w / 2, y - 14, 22, '#ffffff', '#6a0a1c', 6);
    ctx.fillStyle = '#2a0a14'; ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, 26, 10); ctx.fill();
    ctx.fillStyle = '#4a1a2a'; ctx.beginPath(); ctx.roundRect(x, y, w, 18, 7); ctx.fill();
    const lag = clamp(B.hpLag / BOSS_MAX_HP, 0, 1), cur = clamp(B.hp / BOSS_MAX_HP, 0, 1);
    if (lag > 0) { ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.roundRect(x, y, Math.max(8, w * lag), 18, 7); ctx.fill(); }
    if (cur > 0) {
      const g = ctx.createLinearGradient(0, y, 0, y + 18); g.addColorStop(0, '#ff7a7a'); g.addColorStop(1, '#d81f3a');
      ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y, Math.max(8, w * cur), 18, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.fillRect(x + 4, y + 3, Math.max(0, w * cur - 8), 3);
    }
    ctx.fillStyle = 'rgba(42,10,20,.6)';
    for (let i = 1; i < BOSS_MAX_HP; i++) ctx.fillRect(x + w * i / BOSS_MAX_HP - 1, y + 1, 2, 16);
  }
  // banner
  if (G.bannerT > 0) {
    const k = G.bannerT / 3.2, a = k > 0.9 ? (1 - k) / 0.1 : k < 0.2 ? k / 0.2 : 1;
    ctx.globalAlpha = clamp(a, 0, 1);
    const sc = 1 + Math.sin(G.t * 9) * 0.03;
    ctx.save(); ctx.translate(view.W / 2, VH * 0.34); ctx.scale(sc, sc);
    outlineText('FINAL BOSS', 0, 0, 64, '#ff5a6e', '#2a0a14', 10);
    outlineText('SALAR DEV', 0, 56, 40, '#ffffff', '#6a0a1c', 8);
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // hint
  if (G.hintT > 0 && G.phase === 'regular') {
    ctx.globalAlpha = Math.min(1, G.hintT);
    const msg = isTouchDevice ? 'Punch rivals or jump on their heads  ·  reach 99 Marks' : 'A/D move · W/Space jump · J/Z/Click punch · stomp heads  ·  reach 99 Marks';
    outlineText(msg, view.W / 2, VH - 24, 17, '#ffffff', '#17204e', 5);
    ctx.globalAlpha = 1;
  }
}

function drawMenuScene() {
  // the four heroes strolling along the grass
  for (let i = 0; i < HEROES.length; i++) {
    const h = HEROES[i];
    const x = view.W * 0.26 + i * 118 + Math.sin(G.t * 0.7 + i) * 6;
    const anim = G.t * 1.9 + i * 0.37;
    drawShadow(x, GROUND, 52, 0);
    drawHero(h, x, GROUND, 1, MOVE_SPEED * 0.7, true, 0, anim, G.t);
  }
}

function render() {
  const s = view.scale;
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  if (!ART.ground) { ctx.fillStyle = '#79c7f0'; ctx.fillRect(0, 0, view.W, VH); return; }
  const camR = Math.round(G.camX * s) / s;
  drawSky();
  drawClouds(camR);
  drawHills(camR);
  const playing = G.state === 'play' || G.state === 'victory';
  const sx = playing && G.shake > 0 ? rand(-1, 1) * G.shake : 0, sy = playing && G.shake > 0 ? rand(-1, 1) * G.shake * 0.6 : 0;
  ctx.save();
  ctx.translate(-camR + sx, sy);
  drawGround(camR);
  if (playing) {
    drawPlatforms(camR);
    // shadows
    drawShadow(P.x, platformBelow(P.x, P.y), 56, GROUND - P.y > 0 ? Math.max(0, platformBelow(P.x, P.y) - P.y) : 0);
    for (const e of G.enemies) drawShadow(e.x, e.y, 64, 0);
    if (G.boss) drawShadow(G.boss.x, GROUND, 100, GROUND - G.boss.y + (G.boss.state === 'defeated' ? 0 : BOSS_HOVER));
    for (const e of G.enemies) drawEnemy(e);
    if (G.boss) drawBoss(G.boss);
    const blink = P.inv > 0 && Math.floor(G.t * 22) % 2 === 0;
    drawHero(G.hero, P.x, P.y, P.face, P.vx, P.onGround, P.atk, P.anim, G.t, blink ? 0.45 : 1);
    drawProjectiles();
  } else {
    if (G.state === 'menu') {          // hero strip is drawn in screen space (camera independent)
      ctx.translate(camR - sx, -sy);
      drawMenuScene();
      ctx.translate(-camR + sx, sy);
    }
  }
  drawParticles();
  drawPops();
  ctx.restore();
  if (playing) drawHUD();
}

/* ------------------------------------------------------------------ */
/* MAIN LOOP                                                          */
/* ------------------------------------------------------------------ */
let last = 0, running = true;
document.addEventListener('visibilitychange', () => { running = !document.hidden; last = 0; if (document.hidden) { keys.clear(); for (const k in held) held[k].clear(); syncButtons(); } });
function frame(ts) {
  requestAnimationFrame(frame);
  if (!running) return;
  const dt = last ? Math.min(0.033, (ts - last) / 1000) : 0.016;
  last = ts;
  const portrait = window.innerHeight > window.innerWidth * 1.05;
  if (!portrait) update(dt);
  render();
}

/* debug / test hooks (harmless in production) */
window.__salar = {
  G, P, HEROES, view,
  startGame, spawnEnemy,
  setMarks: (n) => setMarks(n),
  killNearest: () => { const e = G.enemies[0]; if (e) killEnemy(e, false); return !!e; },
  hitBoss: (n = 1) => { const B = G.boss; if (B) { B.hurtT = 0; B.state = B.state === 'enter' ? 'fight' : B.state; return damageBoss(n, false); } return false; },
  startBoss,
};

boot();
requestAnimationFrame(frame);
})();
