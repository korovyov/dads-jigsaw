/* Jigsaw: a jigsaw table with pinch zoom.
   Plain JavaScript written from scratch. No libraries, and nothing is sent anywhere:
   progress is kept in localStorage and photos in IndexedDB, both on this device only. */
(function () {
'use strict';

/* ===================== small helpers ===================== */
const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const clock = () => performance.now();
const commas = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const CO = [1, 0, -1, 0], SI = [0, 1, 0, -1];           // quarter turns
const MAXN = 5000;                                      // most pieces offered

function random(seed) {                                 // repeatable random numbers
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  return c;
}
function free(c) { if (c) { c.width = 0; c.height = 0; } }   // hands memory back at once on an iPad
const pause = () => new Promise(ok => setTimeout(ok, 0));

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('jigsaw.' + k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('jigsaw.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem('jigsaw.' + k); } catch (e) { /* nothing saved */ } }
};
const prefs = Object.assign({ table: 'blue', sound: true, count: 1036, turn: false, hinted: false }, store.get('prefs') || {});
const savePrefs = () => store.set('prefs', prefs);

const TABLES = [
  { id: 'blue', name: 'Blue', top: '#7191b6', bar: '#456891' },
  { id: 'green', name: 'Green', top: '#5b8a6e', bar: '#35604a' },
  { id: 'grey', name: 'Grey', top: '#9297a0', bar: '#555b66' },
  { id: 'sand', name: 'Sand', top: '#c9b592', bar: '#7a6546' },
  { id: 'dark', name: 'Dark', top: '#33383f', bar: '#1c2025' }
];

/* ===================== pictures ===================== */
const LAND = window.JIGSAW_PICTURES || [];
let mine = [];                                          // photos added on this device
const unsaved = {};                                     // photos the browser refused to store

let dbp = null;
function database() {
  if (!dbp) dbp = new Promise((ok, no) => {
    if (!window.indexedDB) { no(new Error('no storage')); return; }
    const q = indexedDB.open('jigsaw', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('photos', { keyPath: 'id' });
    q.onsuccess = () => ok(q.result);
    q.onerror = () => no(q.error);
  });
  return dbp;
}
function photos(how, work) {
  const go = () => database().then(d => new Promise((ok, no) => {
    const t = d.transaction('photos', how), r = work(t.objectStore('photos'));
    t.oncomplete = () => ok(r && r.result);
    t.onerror = t.onabort = () => no(t.error);
  }));
  return go().catch(() => { dbp = null; return go(); });  // iPads sometimes drop the first connection
}
function loadImage(src) {
  return new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error('That picture could not be opened.'));
    im.src = src;
  });
}
function toCanvas(im, w, h) {
  const c = newCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(im, 0, 0, c.width, c.height);
  return c;
}
function sensible(w, h) {                               // big enough to zoom, small enough for an iPad
  const f = Math.min(1, 3200 / Math.max(w, h), Math.sqrt(8.2e6 / (w * h)));
  return { w: Math.round(w * f), h: Math.round(h * f) };
}
const about = id => LAND.find(p => p.id === id) || mine.find(p => p.id === id) || null;
const thumbOf = p => p.thumb || 'pictures/' + p.id + '-small.jpg';

async function pictureCanvas(id, w, h) {
  let im, url = '';
  if (LAND.some(p => p.id === id)) im = await loadImage('pictures/' + id + '.jpg');
  else if (unsaved[id]) im = unsaved[id];
  else {
    const rec = await photos('readonly', s => s.get(id));
    if (!rec) throw new Error('That photo is no longer on this device.');
    url = URL.createObjectURL(new Blob([rec.data], { type: 'image/jpeg' }));
    im = await loadImage(url);
  }
  const s = w ? { w, h } : sensible(im.naturalWidth || im.width, im.naturalHeight || im.height);
  const c = toCanvas(im, s.w, s.h);
  if (url) URL.revokeObjectURL(url);
  return c;
}
async function addPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url), W = im.naturalWidth, H = im.naturalHeight, s = sensible(W, H);
    const big = toCanvas(im, s.w, s.h), f = 480 / Math.max(s.w, s.h), small = toCanvas(big, s.w * f, s.h * f);
    const day = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const p = { id: 'my-' + Date.now(), name: 'My photo, ' + day, w: s.w, h: s.h, thumb: small.toDataURL('image/jpeg', .8) };
    const blob = await new Promise(ok => big.toBlob(ok, 'image/jpeg', .9));
    const data = await new Response(blob).arrayBuffer();
    try { await photos('readwrite', st => st.put(Object.assign({ data }, p))); free(big); }
    catch (e) { unsaved[p.id] = big; toast('This photo can be played now, but private browsing stops it being saved.'); }
    mine.unshift(p); free(small);
    if (Math.max(W, H) < 1000) toast('This photo is small, so pieces may look blurry when you zoom in.');
    return p;
  } finally { URL.revokeObjectURL(url); }
}

/* ===================== cutting the picture ===================== */
const PADK = .34;                                       // room around a piece for its tabs

function cutLine(ax, ay, bx, by, m, rand) {             // one shared edge, as a run of curves
  const L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
  const side = rand() < .5 ? -1 : 1, nx = -uy * side, ny = ux * side;
  const k = L * (.5 + (rand() - .5) * .13);             // where the tab sits
  const nw = m * (.074 + rand() * .018), br = m * (.116 + rand() * .02);
  const th = m * (.232 + rand() * .042), lean = m * (rand() - .5) * .05;
  const b1 = m * (rand() - .5) * .1, b2 = m * (rand() - .5) * .1;
  const yb = th - br * .95, q = .5523, y0 = m * .05;
  const pts = [
    k * .55, b1, k - nw + m * .02, -m * .042, k - nw, y0,
    k - nw - m * .012, y0 + m * .05, k - br + lean, yb - m * .062, k - br + lean, yb,
    k - br + lean, yb + q * (th - yb), k + lean - q * br, th, k + lean, th,
    k + lean + q * br, th, k + br + lean, yb + q * (th - yb), k + br + lean, yb,
    k + br + lean, yb - m * .062, k + nw + m * .012, y0 + m * .05, k + nw, y0,
    k + nw - m * .02, -m * .042, L - (L - k) * .55, b2, L, 0
  ];
  const e = new Float64Array(2 + pts.length);
  e[0] = ax; e[1] = ay;
  for (let j = 0; j < pts.length; j += 2) {
    e[j + 2] = ax + ux * pts[j] + nx * pts[j + 1];
    e[j + 3] = ay + uy * pts[j] + ny * pts[j + 1];
  }
  return e;
}
function makeCuts(p) {
  const rand = random(p.seed), nv = p.cols + 1, j = .07 * p.m;
  p.vx = new Float64Array(nv * (p.rows + 1)); p.vy = new Float64Array(nv * (p.rows + 1));
  for (let r = 0; r <= p.rows; r++) for (let c = 0; c <= p.cols; c++) {
    p.vx[r * nv + c] = c * p.cw + (c > 0 && c < p.cols ? (rand() - .5) * j : 0);
    p.vy[r * nv + c] = r * p.ch + (r > 0 && r < p.rows ? (rand() - .5) * j : 0);
  }
  p.across = []; p.down = [];
  const cut = (a, b) => cutLine(p.vx[a], p.vy[a], p.vx[b], p.vy[b], p.m, rand);
  for (let r = 1; r < p.rows; r++) for (let c = 0; c < p.cols; c++) p.across.push(cut(r * nv + c, r * nv + c + 1));
  for (let r = 0; r < p.rows; r++) for (let c = 1; c < p.cols; c++) p.down.push(cut(r * nv + c, (r + 1) * nv + c));
}
function forward(t, e) { for (let k = 2; k < e.length; k += 6) t.bezierCurveTo(e[k], e[k + 1], e[k + 2], e[k + 3], e[k + 4], e[k + 5]); }
function backward(t, e) { for (let k = e.length - 6; k >= 2; k -= 6) t.bezierCurveTo(e[k + 2], e[k + 3], e[k], e[k + 1], e[k - 2], e[k - 1]); }
function pathOf(p, i) {
  if (p.paths[i]) return p.paths[i];
  const t = new Path2D(), nv = p.cols + 1, c = i % p.cols, r = (i / p.cols) | 0, a = r * nv + c, b = a + nv;
  t.moveTo(p.vx[a], p.vy[a]);
  if (r === 0) t.lineTo(p.vx[a + 1], p.vy[a + 1]); else forward(t, p.across[(r - 1) * p.cols + c]);
  if (c === p.cols - 1) t.lineTo(p.vx[b + 1], p.vy[b + 1]); else forward(t, p.down[r * (p.cols - 1) + c]);
  if (r === p.rows - 1) t.lineTo(p.vx[b], p.vy[b]); else backward(t, p.across[r * p.cols + c]);
  if (c === 0) t.lineTo(p.vx[a], p.vy[a]); else backward(t, p.down[r * (p.cols - 1) + c - 1]);
  t.closePath();
  return (p.paths[i] = t);
}
function halves(c) {                                    // smaller copies, so small pieces stay smooth
  const out = [{ c, fx: 1, fy: 1 }];
  let s = c;
  while (Math.max(s.width, s.height) > 420) {
    const h = toCanvas(s, s.width / 2, s.height / 2);
    out.push({ c: h, fx: h.width / c.width, fy: h.height / c.height });
    s = h;
  }
  return out;
}
function newPuzzle(spec, pic) {
  const p = {
    id: spec.id, pic: spec.pic, name: spec.name, cols: spec.cols, rows: spec.rows, n: spec.cols * spec.rows,
    seed: spec.seed, rotate: !!spec.rotate, w: pic.width, h: pic.height, W: 1, H: 1,
    order: [], of: [], hand: [], edgesOnly: false, fresh: true, ms: 0, done: false, paths: [], mips: halves(pic)
  };
  p.cw = p.w / p.cols; p.ch = p.h / p.rows; p.m = Math.min(p.cw, p.ch); p.pad = p.m * PADK;
  makeCuts(p);
  return p;
}
function ink(c, p, i, k) {                              // draws piece i in picture units; k = screen dots per unit
  const col = i % p.cols, row = (i / p.cols) | 0, t = pathOf(p, i);
  let mip = p.mips[0];
  for (const q of p.mips) if (q.fx >= k * .95) mip = q;
  const x0 = Math.max(0, col * p.cw - p.pad), y0 = Math.max(0, row * p.ch - p.pad);
  const x1 = Math.min(p.w, (col + 1) * p.cw + p.pad), y1 = Math.min(p.h, (row + 1) * p.ch + p.pad), d = p.m * .02;
  c.save();
  c.clip(t);
  c.imageSmoothingQuality = 'high';
  c.drawImage(mip.c, x0 * mip.fx, y0 * mip.fy, (x1 - x0) * mip.fx, (y1 - y0) * mip.fy, x0, y0, x1 - x0, y1 - y0);
  c.lineJoin = 'round'; c.lineWidth = p.m * .046;       // light from the top left, shade at the bottom right
  c.strokeStyle = 'rgba(255,255,255,.42)'; c.translate(d, d); c.stroke(t);
  c.strokeStyle = 'rgba(0,0,0,.4)'; c.translate(-2 * d, -2 * d); c.stroke(t);
  c.restore();
  c.lineJoin = 'round'; c.lineWidth = Math.max(p.m * .012, .9 / k); c.strokeStyle = 'rgba(16,20,28,.6)'; c.stroke(t);
}

/* ===================== ready-drawn pieces =====================
   Each piece is drawn once at the size it is needed and then stamped, which keeps
   pinching smooth. Sharper copies are made for whatever is on screen after a zoom. */
const LV = [20, 30, 45, 68, 100, 150, 225, 340, 510, 765];
let atlas = null, shades = null, frameNo = 0;
const levelFor = dots => { for (let l = 0; l < LV.length; l++) if (LV[l] >= dots * .88) return l; return LV.length - 1; };

function dropAtlas() {
  if (atlas) atlas.pages.forEach(g => free(g.c));
  if (shades) shades.pages.forEach(free);
  atlas = shades = null;
}
function evict() {
  let v = null;
  for (const g of atlas.pages) if (!g.keep && g.used < frameNo && (!v || g.used < v.used)) v = g;
  if (!v) return false;
  v.own.forEach(i => { atlas.at[v.level][i] = null; });
  atlas.pages.splice(atlas.pages.indexOf(v), 1);
  atlas.area -= v.c.width * v.c.height;
  free(v.c);
  return true;
}
function addPage(p, level, keep, count) {
  const k = LV[level] / p.m, sw = Math.ceil((p.cw + 2 * p.pad) * k) + 2, sh = Math.ceil((p.ch + 2 * p.pad) * k) + 2;
  const nx = clamp(Math.floor(2048 / sw), 1, Math.max(1, count)), ny = clamp(Math.floor(2048 / sh), 1, Math.max(1, Math.ceil(count / nx)));
  while (atlas.area + nx * sw * ny * sh > atlas.limit && evict()) { /* make room */ }
  const c = newCanvas(nx * sw, ny * sh);
  const g = { c, x: c.getContext('2d'), level, k, sw, sh, nx, room: nx * ny, own: [], keep, used: frameNo };
  atlas.pages.push(g); atlas.area += c.width * c.height;
  return g;
}
function addSprite(p, level, i, keep, left) {
  let g = null;
  for (const q of atlas.pages) if (q.level === level && q.own.length < q.room) { g = q; break; }
  if (!g) g = addPage(p, level, keep, left);
  const s = g.own.length, x = (s % g.nx) * g.sw, y = ((s / g.nx) | 0) * g.sh;
  g.own.push(i); g.used = frameNo;
  const col = i % p.cols, row = (i / p.cols) | 0;
  g.x.save();
  g.x.setTransform(g.k, 0, 0, g.k, x + 1 - (col * p.cw - p.pad) * g.k, y + 1 - (row * p.ch - p.pad) * g.k);
  ink(g.x, p, i, g.k);
  g.x.restore();
  if (!atlas.at[level]) atlas.at[level] = new Array(p.n);
  atlas.at[level][i] = { g, x: x + 1, y: y + 1 };
}
function sprite(i, want) {
  const at = atlas.at;
  let s = at[want] && at[want][i];
  if (s) return s;
  for (let d = 1; d < LV.length; d++) {
    s = at[want + d] && at[want + d][i]; if (s) return s;
    s = at[want - d] && at[want - d][i]; if (s) return s;
  }
  return null;
}
async function makeSprites(p, progress) {
  dropAtlas();
  atlas = { at: LV.map(() => null), pages: [], area: 0, limit: 28e6 };
  const cell = p.n > 1500 ? 18 : 26, k = cell / p.m;
  const sw = Math.ceil((p.cw + 2 * p.pad) * k) + 2, sh = Math.ceil((p.ch + 2 * p.pad) * k) + 2, nx = Math.floor(2048 / sw), ny = Math.floor(2048 / sh);
  shades = { k, sw, sh, nx, per: nx * ny, pages: [] };
  const base = levelFor(p.m * fitScale(p) * dpr);
  let t = clock();
  for (let i = 0; i < p.n; i++) {
    const s = i % shades.per;
    if (s === 0) shades.pages.push(newCanvas(nx * sw, Math.min(ny, Math.ceil((p.n - i) / nx)) * sh));
    const x = shades.pages[shades.pages.length - 1].getContext('2d'), col = i % p.cols, row = (i / p.cols) | 0;
    x.setTransform(k, 0, 0, k, (s % nx) * sw + 1 - (col * p.cw - p.pad) * k, ((s / nx) | 0) * sh + 1 - (row * p.ch - p.pad) * k);
    x.lineJoin = 'round'; x.fillStyle = 'rgba(0,0,0,.6)'; x.fill(pathOf(p, i));
    x.strokeStyle = 'rgba(0,0,0,.2)';
    for (const w of [.04, .08, .12]) { x.lineWidth = p.m * w; x.stroke(pathOf(p, i)); }
    addSprite(p, base, i, true, p.n - i);
    if (clock() - t > 24) { progress(i / p.n); await pause(); t = clock(); }
  }
}

/* ===================== the view ===================== */
const stage = $('stage'), cv = $('table'), cx = cv.getContext('2d', { alpha: false });
const still = document.createElement('canvas'), stillX = still.getContext('2d', { alpha: false });
const view = { x: 0, y: 0, s: 1 };
let P = null, dpr = 1, SW = 1, SH = 1, stageX = 0, stageY = 0, inset = 0, safe = 0;
let scene = 0, stillKey = '', wanting = [], wantLevel = 0, lastMove = 0;

const fitScale = p => Math.min(SW / p.W, (SH - inset - safe) / p.H);
const maxScale = () => Math.max(fitScale(P) * 3, 240 / P.m);
const closeScale = () => clamp(92 / P.m, fitScale(P) * 1.8, maxScale());
const atFit = () => view.s <= fitScale(P) * 1.015;

function clampView(v) {
  const f = fitScale(P), slack = Math.min(40, (v.s / f - 1) * 400) / v.s;
  const vw = SW / v.s, vh = (SH - inset - safe) / v.s;
  v.x = vw >= P.W ? (P.W - vw) / 2 : clamp(v.x, -slack, P.W - vw + slack);
  v.y = vh >= P.H ? (P.H - vh) / 2 : clamp(v.y, -slack, P.H - vh + slack);
  return v;
}
function fitView() { return clampView({ x: 0, y: 0, s: fitScale(P) }); }
function viewAt(px, py, s) {                            // same spot under the finger, new size
  s = clamp(s, fitScale(P), maxScale());
  return clampView({ x: view.x + px / view.s - px / s, y: view.y + py / view.s - py / s, s });
}
let flight = null;
function fly(to, ms) {
  coast = null;
  if (calm || !ms) { Object.assign(view, to); flight = null; }
  else flight = { a: { x: view.x, y: view.y, s: view.s }, b: to, t0: clock(), ms };
  invalidate();
}
function flying(t) {
  const { a, b, t0, ms } = flight, u = clamp((t - t0) / ms, 0, 1), e = u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u);
  if (u >= 1) { Object.assign(view, b); flight = null; return; }
  const s = a.s * Math.pow(b.s / a.s, e);
  if (Math.abs(b.s / a.s - 1) < .02) { view.x = a.x + (b.x - a.x) * e; view.y = a.y + (b.y - a.y) * e; }
  else {                                                // zoom about the one point both views share
    const wx = (b.x * b.s - a.x * a.s) / (b.s - a.s), wy = (b.y * b.s - a.y * a.s) / (b.s - a.s);
    view.x = wx - (wx - a.x) * a.s / s; view.y = wy - (wy - a.y) * a.s / s;
  }
  view.s = s;
}
function covered() {                                    // height of the bar along the bottom, if one is showing
  const b = [$('hand'), $('done')].find(e => !e.hidden);
  return b ? Math.max(0, b.offsetHeight - safe) : 0;
}
function resize() {
  const r = stage.getBoundingClientRect(), wasFit = P && atFit(), old = SW / Math.max(1, SH);
  const mx = view.x + SW / 2 / view.s, my = view.y + (SH - inset) / 2 / view.s;
  SW = Math.max(1, r.width); SH = Math.max(1, r.height); stageX = r.left; stageY = r.top;
  dpr = Math.min(2, window.devicePixelRatio || 1);
  safe = parseFloat(getComputedStyle($('probe')).paddingBottom) || 0;
  cv.width = still.width = Math.round(SW * dpr); cv.height = still.height = Math.round(SH * dpr);
  stillKey = '';
  if (!P) { invalidate(); return; }                     // no puzzle yet: just redraw the empty table
  inset = covered();
  if (P.fresh && !P.hand.length && Math.abs(old / (SW / SH) - 1) > .05) scatter(P);
  if (wasFit) Object.assign(view, fitView());
  else { view.x = mx - SW / 2 / view.s; view.y = my - (SH - inset) / 2 / view.s; view.s = clamp(view.s, fitScale(P), maxScale()); clampView(view); }
  invalidate();
}

/* ===================== drawing ===================== */
let grain = null;
function grainTile() {                                  // faint, even weave so the table isn't flat
  const c = newCanvas(256, 256), x = c.getContext('2d'), rand = random(7);
  for (let gy = 0; gy < 64; gy++) for (let gx = 0; gx < 64; gx++) {
    const px = (gx + .2 + rand() * .6) * 4, py = (gy + .2 + rand() * .6) * 4;
    x.fillStyle = (rand() < .5 ? 'rgba(255,255,255,' : 'rgba(0,0,0,') + (.02 + rand() * .035).toFixed(3) + ')';
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) if (px + ox > -4 && px + ox < 260 && py + oy > -4 && py + oy < 260) {
      x.beginPath(); x.arc(px + ox, py + oy, 2.3, 0, 7); x.fill();
    }
  }
  return c;
}
function drawTable(c) {
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
  c.fillStyle = TABLES.find(t => t.id === prefs.table).top; c.fillRect(0, 0, cv.width, cv.height);
  if (!P) return;
  if (!grain) grain = c.createPattern(grainTile(), 'repeat');
  const dots = view.s * dpr, f0 = dots * P.m / 60, f = f0 / Math.pow(2, Math.round(Math.log(f0) / Math.LN2)), size = 256 * f;
  const wrap = v => ((v % size) + size) % size - size;
  c.setTransform(f, 0, 0, f, wrap(-view.x * dots), wrap(-view.y * dots));
  c.fillStyle = grain; c.fillRect(0, 0, (cv.width + size) / f, (cv.height + size) / f);
}
const isEdge = i => { const c = i % P.cols, r = (i / P.cols) | 0; return !c || !r || c === P.cols - 1 || r === P.rows - 1; };
const away = g => g.hand || (P.edgesOnly && g.list.length === 1 && !isEdge(g.list[0]));

function drawGroup(c, g, want, lift) {
  const p = P, S = view.s * dpr, co = CO[g.r], si = SI[g.r], tx = (g.x - view.x) * S, ty = (g.y - view.y) * S;
  const X0 = -tx / S, Y0 = -ty / S, X1 = X0 + cv.width / S, Y1 = Y0 + cv.height / S;
  const box = [[X0, Y0, X1, Y1], [Y0, -X1, Y1, -X0], [-X1, -Y1, -X0, -Y0], [-Y1, X0, -Y0, X1]][g.r];
  const c0 = Math.floor((box[0] - p.pad) / p.cw), c1 = Math.floor((box[2] + p.pad) / p.cw);
  const r0 = Math.floor((box[1] - p.pad) / p.ch), r1 = Math.floor((box[3] + p.pad) / p.ch);
  if (g.c1 < c0 || g.c0 > c1 || g.r1 < r0 || g.r0 > r1) return;
  c.setTransform(S * co, S * si, -S * si, S * co, tx, ty);
  const bw = p.cw + 2 * p.pad, bh = p.ch + 2 * p.pad;
  if (shades && !(hurry && p.m * S < 40)) {             // tiny shadows can wait until the table stops moving
    const o = p.m * (lift ? .14 : .05), ox = o * co + o * 1.2 * si, oy = -o * si + o * 1.2 * co, h = shades;
    c.globalAlpha = lift ? .42 : .55;
    for (const i of g.rim) {
      const col = i % p.cols, row = (i / p.cols) | 0;
      if (col < c0 || col > c1 || row < r0 || row > r1) continue;
      const s = i % h.per;
      c.drawImage(h.pages[(i / h.per) | 0], (s % h.nx) * h.sw + 1, ((s / h.nx) | 0) * h.sh + 1, bw * h.k, bh * h.k, col * p.cw - p.pad + ox, row * p.ch - p.pad + oy, bw, bh);
    }
    c.globalAlpha = 1;
  }
  for (const i of g.list) {
    const col = i % p.cols, row = (i / p.cols) | 0;
    if (col < c0 || col > c1 || row < r0 || row > r1) continue;
    const s = sprite(i, want);
    if (!s || s.g.level !== want) wanting.push(i);
    if (!s) continue;
    s.g.used = frameNo;
    c.drawImage(s.g.c, s.x, s.y, bw * s.g.k, bh * s.g.k, col * p.cw - p.pad, row * p.ch - p.pad, bw, bh);
  }
}
function drawScene(c, skip) {
  drawTable(c);
  c.imageSmoothingEnabled = true;
  for (const g of P.order) if (g !== skip && !away(g)) drawGroup(c, g, wantLevel, false);
}
let flash = null, hurry = false;
function drawFlash(c) {                                 // a brief glow where pieces just joined
  const u = (clock() - flash.t0) / 420;
  if (u >= 1) { flash = null; return; }
  const p = P, S = view.s * dpr, g = flash.g, bw = p.cw + 2 * p.pad, bh = p.ch + 2 * p.pad;
  c.setTransform(S * CO[g.r], S * SI[g.r], -S * SI[g.r], S * CO[g.r], (g.x - view.x) * S, (g.y - view.y) * S);
  c.globalCompositeOperation = 'lighter'; c.globalAlpha = .6 * (1 - u);
  for (const i of flash.list) {
    const s = sprite(i, wantLevel);
    if (s) c.drawImage(s.g.c, s.x, s.y, bw * s.g.k, bh * s.g.k, (i % p.cols) * p.cw - p.pad, ((i / p.cols) | 0) * p.ch - p.pad, bw, bh);
  }
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
}
function paint() {
  frameNo++; wanting = [];
  if (!P || !atlas) { drawTable(cx); return; }
  wantLevel = levelFor(P.m * view.s * dpr);
  const was = hurry;
  hurry = P.order.length > 1200 && !!(flight || coast || glide || ((mode === 'pinch' || mode === 'pan') && clock() - lastMove < 90));
  if (was && !hurry) scene++;
  if (drag || flash) {                                  // everything else stands still, so reuse it
    const skip = drag ? drag.g : null, key = [view.x, view.y, view.s, scene, skip ? skip.list[0] : -1].join();
    if (key !== stillKey) { drawScene(stillX, skip); stillKey = key; }
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.globalAlpha = 1; cx.drawImage(still, 0, 0);
    if (flash) drawFlash(cx);
    if (drag) drawGroup(cx, drag.g, wantLevel, true);
  } else { stillKey = ''; drawScene(cx, null); }
}
function sharpen() {                                    // redraw what's on screen at the right size, a little at a time
  const t = clock();
  let did = 0;
  for (const i of wanting) {
    if (atlas.at[wantLevel] && atlas.at[wantLevel][i]) continue;
    addSprite(P, wantLevel, i, false, P.n); did++;
    if (clock() - t > 9) break;
  }
  if (did) { scene++; invalidate(); }
}

let raf = 0, dirty = false, lastT = 0;
function invalidate() { dirty = true; if (!raf) raf = requestAnimationFrame(frame); }
function frame() {
  raf = 0;
  const t = clock(), dt = Math.min(50, t - lastT || 16);
  lastT = t;
  if (flight) { flying(t); dirty = true; }
  if (coast) { coasting(dt); dirty = true; }
  if (glide) { gliding(t); dirty = true; }
  if (drag && nudge(dt)) dirty = true;
  if (flash) dirty = true;
  if (dirty) { dirty = false; paint(); }
  const moving = flight || coast || glide || ((mode === 'pinch' || mode === 'pan') && t - lastMove < 90);
  if (P && atlas && wanting.length && !moving) sharpen();
  if (hurry && !moving) dirty = true;
  if (dirty || flight || coast || glide || flash || drag || hurry || (wanting.length && moving)) { if (!raf) raf = requestAnimationFrame(frame); }
}

/* ===================== groups of joined pieces =====================
   A group remembers where the picture's top left corner would be. Two neighbours fit
   exactly when those corners meet, so joining is one simple distance check. */
function measure(p, g) {
  g.c0 = g.r0 = 1e9; g.c1 = g.r1 = -1; g.rim = [];
  for (const i of g.list) {
    const c = i % p.cols, r = (i / p.cols) | 0;
    if (c < g.c0) g.c0 = c; if (c > g.c1) g.c1 = c; if (r < g.r0) g.r0 = r; if (r > g.r1) g.r1 = r;
    if (!c || !r || c === p.cols - 1 || r === p.rows - 1 || p.of[i - 1] !== g || p.of[i + 1] !== g || p.of[i - p.cols] !== g || p.of[i + p.cols] !== g) g.rim.push(i);
  }
}
function addGroup(p, list, x, y, r) {
  const g = { x, y, r, list, moved: false, hand: false, pic: null };
  for (const i of list) p.of[i] = g;
  p.order.push(g); measure(p, g);
  return g;
}
function boxOf(g) {                                     // left, top, right, bottom on the table
  const x0 = g.c0 * P.cw, y0 = g.r0 * P.ch, x1 = (g.c1 + 1) * P.cw, y1 = (g.r1 + 1) * P.ch;
  return turnBox(g, x0, y0, x1, y1);
}
function turnBox(g, x0, y0, x1, y1) {
  const co = CO[g.r], si = SI[g.r], ax = x0 * co - y0 * si, ay = x0 * si + y0 * co, bx = x1 * co - y1 * si, by = x1 * si + y1 * co;
  return [g.x + Math.min(ax, bx), g.y + Math.min(ay, by), g.x + Math.max(ax, bx), g.y + Math.max(ay, by)];
}
function spotFor(g, x, y) {                             // where the corner goes so the group is centred on x, y
  const mx = (g.c0 + g.c1 + 1) / 2 * P.cw, my = (g.r0 + g.r1 + 1) / 2 * P.ch;
  return { x: x - (mx * CO[g.r] - my * SI[g.r]), y: y - (mx * SI[g.r] + my * CO[g.r]) };
}
function centreOn(g, x, y) { const s = spotFor(g, x, y); g.x = s.x; g.y = s.y; }
function toPicture(g, wx, wy) {
  const dx = wx - g.x, dy = wy - g.y;
  return { x: dx * CO[g.r] + dy * SI[g.r], y: -dx * SI[g.r] + dy * CO[g.r] };
}
const layer = g => (g.list.length > 1 ? g.list.length : 0);
const restack = () => P.order.sort((a, b) => layer(b) - layer(a));   // big sections underneath, loose pieces on top

const probeX = newCanvas(4, 4).getContext('2d');
function pick(px, py, finger) {
  const wx = view.x + px / view.s, wy = view.y + py / view.s;
  let near = null, best = finger ? 12 / view.s : 0;
  for (let k = P.order.length - 1; k >= 0; k--) {
    const g = P.order[k];
    if (away(g)) continue;
    const q = toPicture(g, wx, wy), c = Math.floor(q.x / P.cw), r = Math.floor(q.y / P.ch);
    if (c < g.c0 - 1 || c > g.c1 + 1 || r < g.r0 - 1 || r > g.r1 + 1) continue;
    for (let rr = Math.max(0, r - 1); rr <= Math.min(P.rows - 1, r + 1); rr++) for (let cc = Math.max(0, c - 1); cc <= Math.min(P.cols - 1, c + 1); cc++) {
      const i = rr * P.cols + cc;
      if (P.of[i] !== g) continue;
      if (probeX.isPointInPath(pathOf(P, i), q.x, q.y)) return { g, i };
      const d = Math.hypot(Math.max(cc * P.cw - q.x, 0, q.x - (cc + 1) * P.cw), Math.max(rr * P.ch - q.y, 0, q.y - (rr + 1) * P.ch));
      if (d < best) { best = d; near = { g, i }; }
    }
  }
  return near;
}
function join(a, b) {
  const big = a.list.length >= b.list.length ? a : b, small = big === a ? b : a;
  for (const i of small.list) { P.of[i] = big; big.list.push(i); }
  P.order.splice(P.order.indexOf(small), 1);
  big.moved = true; big.pic = null;
  measure(P, big);
  return big;
}
function snap(g) {                                      // join to every neighbour that is close enough
  const reach = clamp(18 / view.s, .2 * P.m, .38 * P.m);
  let cur = g, n = 0;
  for (;;) {
    let best = null, bd = reach;
    for (const i of cur.list) {
      const c = i % P.cols, r = (i / P.cols) | 0;
      for (const j of [c ? i - 1 : -1, c < P.cols - 1 ? i + 1 : -1, r ? i - P.cols : -1, r < P.rows - 1 ? i + P.cols : -1]) {
        if (j < 0) continue;
        const h = P.of[j];
        if (h === cur || h.r !== cur.r || away(h)) continue;
        const d = Math.hypot(h.x - cur.x, h.y - cur.y);
        if (d < bd) { bd = d; best = h; }
      }
    }
    if (!best) return { g: cur, n };
    cur = join(cur, best); n++;
  }
}
function settle(g) {                                    // after a drop or a turn
  const list = g.list.slice(), was = borderDone(), res = snap(g);
  restack();
  if (res.n) {
    sound.click();
    if (list.length < 400) flash = { g: res.g, list, t0: clock() };
    if (!was && borderDone() && P.order.length > 1) toast(P.edgesOnly ? 'The border is done! Tap Edges to bring the other pieces back.' : 'The border is done!');
  }
  changed();
}
function borderDone() {
  const g = P.of[0];
  if (g.list.length < 2 * (P.cols + P.rows) - 4) return false;
  for (let i = 0; i < P.n; i++) if (isEdge(i) && P.of[i] !== g) return false;
  return true;
}
function changed() {
  scene++; P.fresh = false;
  updateBar(); saveSoon(); invalidate();
  if (P.order.length === 1 && !P.hand.length && !P.done) finished();
}

/* ===================== laying pieces out around the table ===================== */
function findSpots(W, H, keep) {
  const pw = P.rotate ? Math.max(P.cw, P.ch) : P.cw, ph = P.rotate ? pw : P.ch;
  const nx = Math.max(1, Math.floor(W / (pw * 1.5))), ny = Math.max(1, Math.floor(H / (ph * 1.5))), gx = W / nx, gy = H / ny;
  const hx = pw * .7, hy = ph * .7, out = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = (i + .5) * gx, y = (j + .5) * gy;
    let ok = true;
    for (const b of keep) if (x + hx > b[0] && x - hx < b[2] && y + hy > b[1] && y - hy < b[3]) { ok = false; break; }
    if (ok) out.push({ x, y, ring: Math.min(i, nx - 1 - i, j, ny - 1 - j), a: Math.atan2((y - H / 2) / H, (x - W / 2) / W) });
  }
  out.gx = gx; out.gy = gy;
  return out.sort((p, q) => p.ring - q.ring || p.a - q.a);
}
function arrange(loose, ms, rand) {
  const wasFit = P.W > 1 && atFit(), set = new Set(loose), keep = [];
  let main = null;
  for (const g of P.order) if (!set.has(g) && !away(g)) { keep.push(boxOf(g)); if (g.list.length > 1 && (!main || g.list.length > main.list.length)) main = g; }
  // keep clear the area where the finished puzzle will end up
  const core = main ? turnBox(main, -.04 * P.w, -.04 * P.h, 1.04 * P.w, 1.04 * P.h) : [P.W / 2 - P.w * .54, P.H / 2 - P.h * .54, P.W / 2 + P.w * .54, P.H / 2 + P.h * .54];
  const mx = (core[0] + core[2]) / 2, my = (core[1] + core[3]) / 2;
  keep.push(core);
  let hw = 0, hh = 0;
  for (const b of keep) { hw = Math.max(hw, mx - b[0], b[2] - mx); hh = Math.max(hh, my - b[1], b[3] - my); }
  const shape = SW / (SH - safe), pw = (P.rotate ? Math.max(P.cw, P.ch) : P.cw) * 1.5, ph = (P.rotate ? Math.max(P.cw, P.ch) : P.ch) * 1.5;
  let W = Math.max(2 * hw, 2 * hh * shape, Math.sqrt((loose.length * pw * ph + (core[2] - core[0]) * (core[3] - core[1])) * shape)), spots, H;
  for (let k = 0; k < 300; k++, W *= 1.015) {
    H = W / shape;
    const dx = W / 2 - mx, dy = H / 2 - my;
    spots = findSpots(W, H, keep.map(b => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]));
    if (spots.length >= loose.length) break;
  }
  const dx = W / 2 - mx, dy = H / 2 - my, first = P.W <= 1;
  for (const g of P.order) { g.x += dx; g.y += dy; }
  view.x += dx; view.y += dy; P.W = W; P.H = H;
  if (rand) for (let k = loose.length - 1; k > 0; k--) { const j = (rand() * (k + 1)) | 0, t = loose[k]; loose[k] = loose[j]; loose[j] = t; }
  else {                                                // nearest spots first, so nothing travels further than it must
    const rank = new Map();
    for (const g of loose) {
      const b = boxOf(g), x = (b[0] + b[2]) / 2, y = (b[1] + b[3]) / 2;
      rank.set(g, { ring: Math.floor(Math.max(0, Math.min(x / spots.gx, (W - x) / spots.gx, y / spots.gy, (H - y) / spots.gy))), a: Math.atan2((y - H / 2) / H, (x - W / 2) / W) });
    }
    loose.sort((g, h) => rank.get(g).ring - rank.get(h).ring || rank.get(g).a - rank.get(h).a);
  }
  const j = rand || random(P.seed + 5), trip = [];
  loose.forEach((g, k) => {
    const s = spots[k], t = spotFor(g, s.x + (j() - .5) * P.cw * .1, s.y + (j() - .5) * P.ch * .1);
    if (ms && !calm) trip.push({ g, x0: g.x, y0: g.y, x1: t.x, y1: t.y }); else { g.x = t.x; g.y = t.y; }
  });
  if (trip.length) glide = { trip, t0: clock(), ms };
  if (first) Object.assign(view, fitView()); else if (wasFit) fly(fitView(), ms); else clampView(view);
  scene++; invalidate();
}
function scatter(p) {
  const rand = random(p.seed ^ 0x5bd1e995);
  p.order = []; p.W = p.H = 1;
  const loose = [];
  for (let i = 0; i < p.n; i++) loose.push(addGroup(p, [i], 0, 0, p.rotate ? (rand() * 4) | 0 : 0));
  arrange(loose, 0, rand);
}
let glide = null;
function gliding(t) {
  const u = clamp((t - glide.t0) / glide.ms, 0, 1), e = 1 - Math.pow(1 - u, 3);
  for (const m of glide.trip) { m.g.x = m.x0 + (m.x1 - m.x0) * e; m.g.y = m.y0 + (m.y1 - m.y0) * e; }
  scene++;
  if (u >= 1) { glide = null; saveSoon(); }
}
function landAll() {                                    // skip to the end of any movement under way, and show it
  if (glide || flight) { scene++; invalidate(); }
  if (glide) { glide.t0 = -1e9; gliding(clock()); }
  if (flight) { Object.assign(view, flight.b); flight = null; }
  coast = null;
}
function tidy() {
  landAll();
  const single = P.order.filter(g => g.list.length === 1 && !away(g));
  const loose = single.length < 10 ? single : single.filter(g => !g.moved);
  if (!loose.length) { toast('There is nothing to tidy.'); return; }
  loose.forEach(g => { g.moved = false; });
  arrange(loose, 500); updateBar(); saveSoon();
}
function toggleEdges() {
  if (!P) return;
  landAll();
  if (!P.edgesOnly && borderDone()) { tidy(); return; }
  P.edgesOnly = !P.edgesOnly;
  arrange(P.order.filter(g => g.list.length === 1 && !g.moved && !away(g)), 500);
  toast(P.edgesOnly ? 'Showing only the edge pieces' : 'All the pieces are back');
  P.fresh = false; updateBar(); saveSoon();
}

/* ===================== fingers ===================== */
const fingers = new Map();
let mode = 'idle', press = null, pinch = null, drag = null, coast = null, trail = [], lastTap = null, picking = false;

const tooBig = g => {                                   // a section that fills the screen slides the table instead
  if (g.list.length < 2 || atFit()) return false;
  const b = boxOf(g);
  return (b[2] - b[0]) * view.s > SW * .6 || (b[3] - b[1]) * view.s > (SH - inset) * .6;
};
function slide(dx, dy) { view.x -= dx / view.s; view.y -= dy / view.s; clampView(view); invalidate(); }
function startPinch() {
  const [a, b] = Array.from(fingers.values()), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  mode = 'pinch'; press = null;
  pinch = { d: Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)), s: view.s, wx: view.x + mx / view.s, wy: view.y + my / view.s };
}
function doPinch() {
  const [a, b] = Array.from(fingers.values()), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const s = clamp(pinch.s * Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d, fitScale(P), maxScale());
  view.s = s; view.x = pinch.wx - mx / s; view.y = pinch.wy - my / s;
  clampView(view);
  pinch.wx = view.x + mx / s; pinch.wy = view.y + my / s;
  invalidate();
}
function startDrag(g, f, x0, y0) {
  mode = 'drag'; press = null;
  drag = { g, id: f.id, helper: null, t0: clock(), far: 0, ox: view.x + x0 / view.s - g.x, oy: view.y + y0 / view.s - g.y, fx: g.x, fy: g.y, x0, y0, ready: {} };
  P.order.splice(P.order.indexOf(g), 1); P.order.push(g);
  follow();
}
function follow() {
  const f = fingers.get(drag.id);
  if (!f) return;
  drag.g.x = view.x + f.x / view.s - drag.ox; drag.g.y = view.y + f.y / view.s - drag.oy;
  drag.far = Math.max(drag.far, Math.hypot(f.x - drag.x0, f.y - drag.y0));
  invalidate();
}
function nudge(dt) {                                    // slide the table along when a piece is held near the edge
  const f = fingers.get(drag.id);
  if (!f || atFit()) return false;
  const zone = 54, bottom = SH - inset, rd = drag.ready;
  const push = (name, depth, outward) => {              // only once the finger has headed for that edge
    if (depth <= 0) { rd[name] = true; return 0; }
    if (!rd[name] && outward < 22) return 0;
    return Math.min(1, depth / zone);
  };
  const l = push('l', zone - f.x, drag.x0 - f.x), r = push('r', f.x - (SW - zone), f.x - drag.x0);
  const t = push('t', zone - f.y, drag.y0 - f.y), b = f.y > bottom ? 0 : push('b', f.y - (bottom - zone), f.y - drag.y0);
  if (!l && !r && !t && !b) return false;
  const x = view.x, y = view.y, v = .95 * dt;
  slide((l - r) * v, (t - b) * v);
  if (view.x === x && view.y === y) return false;
  follow();
  return true;
}
function dropBack() {                                   // it was the start of a pinch, not a drag
  drag.g.x = drag.fx; drag.g.y = drag.fy;
  drag = null; restack(); scene++;
}
function endDrag() {
  const { g, id } = drag, f = fingers.get(id) || drag.last;
  const b = boxOf(g), mx = clamp((b[0] + b[2]) / 2, P.cw / 2, P.W - P.cw / 2), my = clamp((b[1] + b[3]) / 2, P.ch / 2, P.H - P.ch / 2);
  const onStrip = f && inset && f.y > SH - inset - safe && g.list.length <= 40;
  drag = null; g.moved = true; mode = 'idle';
  if (onStrip) { collect(g); return; }
  g.x += mx - (b[0] + b[2]) / 2; g.y += my - (b[1] + b[3]) / 2;   // never lost off the table
  settle(g);
  showHand();
}
function down(id, x, y, kind) {
  sound.wake();
  if (!P || !atlas || fingers.has(id) || fingers.size > 1) return;    // a resting palm is ignored
  landAll(); hideHint(false);
  const f = { id, x, y, x0: x, y0: y, t0: clock(), kind };
  fingers.set(id, f);
  if (fingers.size === 1) {
    const hit = pick(x, y, kind !== 'mouse'), big = !!hit && tooBig(hit.g);
    mode = 'press';
    press = { hit, big, timer: big ? setTimeout(() => { if (mode === 'press' && fingers.get(id) === f) { startDrag(hit.g, f, f.x, f.y); drag.far = 99; sound.lift(); } }, 420) : 0 };
    return;
  }
  if (press) clearTimeout(press.timer);
  if (mode === 'drag') {
    if (clock() - drag.t0 > 260 && drag.far > 16) { drag.helper = id; return; }   // hold a piece, slide the table with the other hand
    dropBack();
  }
  startPinch();
}
function move(id, x, y) {
  const f = fingers.get(id);
  if (!f) return;
  const dx = x - f.x, dy = y - f.y;
  if (!dx && !dy) return;
  f.x = x; f.y = y; lastMove = clock();
  if (mode === 'press') {
    if (Math.hypot(x - f.x0, y - f.y0) < (f.kind === 'mouse' ? 3 : 9)) return;   // allow for an unsteady tap
    clearTimeout(press.timer);
    const h = press.hit, big = press.big;
    if (h && !big && picking) { mode = 'sweep'; press = null; collect(h.g); }
    else if (h && !big) startDrag(h.g, f, f.x0, f.y0);
    else { mode = 'pan'; press = null; trail = []; slide(x - f.x0, y - f.y0); }
  } else if (mode === 'pan') {
    trail.push({ t: lastMove, dx, dy }); if (trail.length > 8) trail.shift();
    slide(dx, dy);
  } else if (mode === 'sweep') {
    const h = pick(x, y, false);
    if (h && !tooBig(h.g)) collect(h.g);
  } else if (mode === 'drag') {
    if (id === drag.helper) slide(dx, dy);
    follow();
  } else if (mode === 'pinch' && fingers.size === 2) doPinch();
}
function up(id, cancelled) {
  sound.wake();
  const f = fingers.get(id), was = mode;
  if (!f) return;
  if (mode === 'drag' && drag && id === drag.id) { drag.last = f; fingers.delete(id); endDrag(); }
  else {
    fingers.delete(id);
    if (mode === 'drag') { drag.helper = null; return; }
    if (mode === 'press') {
      clearTimeout(press.timer);
      const p = press;
      press = null; mode = 'idle';
      if (!cancelled) tap(f, p.hit, p.big);
    } else if (mode === 'pan') {
      mode = 'idle';
      const t = clock(), run = trail.filter(k => t - k.t < 90);
      if (!cancelled && !calm && run.length > 1) {
        const span = Math.max(16, t - run[0].t);
        coast = { x: run.reduce((s, k) => s + k.dx, 0) / span, y: run.reduce((s, k) => s + k.dy, 0) / span };
        if (Math.hypot(coast.x, coast.y) < .12) coast = null;
      }
    } else if (mode === 'sweep') mode = 'idle';
  }
  const left = fingers.values().next().value;
  if (left && mode !== 'drag') { mode = 'pan'; trail = []; } else if (!left && mode === 'pinch') mode = 'idle';
  if (!left && (was === 'pan' || was === 'pinch')) saveSoon();
  updateBar(); invalidate();
}
function coasting(dt) {
  const x = view.x, y = view.y;
  slide(coast.x * dt, coast.y * dt);
  const k = Math.exp(-dt / 320);
  coast.x *= k; coast.y *= k;
  if (Math.hypot(coast.x, coast.y) < .02 || (view.x === x && view.y === y)) { coast = null; saveSoon(); }
}
function tap(f, hit, big) {
  const wx = view.x + f.x / view.s, wy = view.y + f.y / view.s, t = clock();
  if (picking && hit && !big) { collect(hit.g); return; }
  if (picking && !hit && P.hand.length) { putDown(P.hand[0], wx, wy); return; }
  if (P.rotate && hit && !big) {
    const g = hit.g, dx = g.x - wx, dy = g.y - wy;
    g.x = wx - dy; g.y = wy + dx; g.r = (g.r + 1) % 4; g.moved = true;
    settle(g);
    return;
  }
  if (lastTap && t - lastTap.t < 420 && Math.hypot(f.x - lastTap.x, f.y - lastTap.y) < 46) {
    lastTap = null;
    fly(view.s < closeScale() * .6 ? viewAt(f.x, f.y, closeScale()) : fitView(), 300);
  } else lastTap = { t, x: f.x, y: f.y };
}

const spot = e => [e.clientX - stageX, e.clientY - stageY];
if (window.PointerEvent) {
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button) return;
    try { cv.setPointerCapture(e.pointerId); } catch (x) { /* fine without it */ }
    down(e.pointerId, spot(e)[0], spot(e)[1], e.pointerType);
  });
  window.addEventListener('pointermove', e => { reaching(e); move(e.pointerId, spot(e)[0], spot(e)[1]); });
  window.addEventListener('pointerup', e => { reached(e); up(e.pointerId, false); });
  window.addEventListener('pointercancel', e => { reach = null; up(e.pointerId, true); });
} else {                                                // very old iPads
  const each = (e, fn) => { for (const t of Array.from(e.changedTouches)) fn(t.identifier, t.clientX - stageX, t.clientY - stageY); };
  cv.addEventListener('touchstart', e => each(e, (i, x, y) => down(i, x, y, 'touch')));
  cv.addEventListener('touchmove', e => each(e, move));
  cv.addEventListener('touchend', e => each(e, i => up(i, false)));
  cv.addEventListener('touchcancel', e => each(e, i => up(i, true)));
}
for (const n of ['touchstart', 'touchmove', 'touchend']) cv.addEventListener(n, e => e.preventDefault(), { passive: false });
for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, e => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', e => e.preventDefault());

// trackpad and mouse wheel, for trying it on a computer
let gest = 0;
stage.addEventListener('gesturestart', () => { gest = view.s; });
stage.addEventListener('gesturechange', e => { if (P && !fingers.size) { Object.assign(view, viewAt(e.clientX - stageX, e.clientY - stageY, gest * e.scale)); lastMove = clock(); updateBar(); invalidate(); } });
cv.addEventListener('wheel', e => {
  e.preventDefault();
  if (!P) return;
  landAll(); hideHint(false); lastMove = clock();
  const wheel = e.deltaMode || (!e.deltaX && Math.abs(e.deltaY) >= 100);
  if (e.ctrlKey || wheel) Object.assign(view, viewAt(spot(e)[0], spot(e)[1], view.s * Math.exp(-clamp(e.deltaY, -60, 60) * (e.ctrlKey ? .012 : .005))));
  else slide(-e.deltaX, -e.deltaY);
  updateBar(); invalidate();
}, { passive: false });

/* ===================== pieces in your hand ===================== */
function portrait(g) {
  const c = newCanvas(196, 196), x = c.getContext('2d'), w = (g.c1 - g.c0 + 1) * P.cw + P.pad * 1.7, h = (g.r1 - g.r0 + 1) * P.ch + P.pad * 1.7, k = 188 / Math.max(w, h);
  x.translate(98, 98); x.rotate(g.r * Math.PI / 2); x.scale(k, k);
  x.translate(-(g.c0 + g.c1 + 1) / 2 * P.cw, -(g.r0 + g.r1 + 1) / 2 * P.ch);
  for (const i of g.list) ink(x, P, i, k);
  c._g = g;
  return c;
}
function collect(g) {
  if (g.hand) return;
  if (g.list.length > 40) { toast('That section is too big to pick up.'); return; }
  g.hand = true; g.moved = true; P.hand.push(g);
  sound.lift(); showHand(); changed();
}
function release(g) { g.hand = false; P.hand.splice(P.hand.indexOf(g), 1); P.order.splice(P.order.indexOf(g), 1); P.order.push(g); }
function putDown(g, x, y) {
  release(g);
  if (!P.hand.length) picking = false;
  centreOn(g, clamp(x, P.cw / 2, P.W - P.cw / 2), clamp(y, P.ch / 2, P.H - P.ch / 2));
  settle(g); showHand();
}
function putAllDown() {                                 // side by side in free spots nearest the middle of the view
  const l = Math.max(0, view.x), t = Math.max(0, view.y), r = Math.min(P.W, view.x + SW / view.s), b = Math.min(P.H, view.y + (SH - inset) / view.s);
  const mx = (l + r) / 2, my = (t + b) / 2, big = Math.max(P.cw, P.ch), px = (P.rotate ? big : P.cw) * 1.5, py = (P.rotate ? big : P.ch) * 1.5;
  const taken = [], free = [];
  for (const g of P.order) if (!away(g)) for (const i of g.list) {
    const c = (i % P.cols + .5) * P.cw, q = (((i / P.cols) | 0) + .5) * P.ch;
    const x = g.x + c * CO[g.r] - q * SI[g.r], y = g.y + c * SI[g.r] + q * CO[g.r];
    if (x > l - px && x < r + px && y > t - py && y < b + py) taken.push([x, y]);
  }
  for (let y = my % py; y < b - py * .45; y += py) for (let x = mx % px; x < r - px * .45; x += px) {
    if (x < l + px * .45 || y < t + py * .45) continue;
    if (!taken.some(q => Math.abs(q[0] - x) < px * .82 && Math.abs(q[1] - y) < py * .82)) free.push([x, y, Math.hypot(x - mx, y - my)]);
  }
  free.sort((p, q) => p[2] - q[2]);
  const list = P.hand.slice();
  list.forEach((g, k) => { release(g); const s = free[k] || [mx + (k % 9 - 4) * px * .5, my + ((k / 9 | 0) % 7 - 3) * py * .5]; centreOn(g, s[0], s[1]); });
  picking = false;                                      // so the next drag moves them instead of scooping them up again
  restack(); changed(); showHand();
}
function showHand() {
  const n = P ? P.hand.length : 0, on = !!P && (picking || n > 0), box = $('hand'), list = $('handList');
  const fit = P && atFit();
  box.hidden = !on;
  const h = covered();
  if (h !== inset) { inset = h; if (P) { if (fit) fly(fitView(), 200); else clampView(view); } }
  $('handText').textContent = n ? n + (n === 1 ? ' piece' : ' pieces') + ' in your hand. Drag one out to use it.' : 'Tap the pieces you want to pick up. They will wait here.';
  $('handText').className = n ? '' : 'wide';
  $('handDrop').hidden = !n;
  const want = P ? P.hand : [], have = Array.from(list.children);
  have.forEach(c => { if (want.indexOf(c._g) < 0) list.removeChild(c); else c.style.visibility = ''; });
  want.forEach(g => { if (!have.some(c => c._g === g)) { list.appendChild(portrait(g)); list.scrollLeft = 1e6; } });
  updateBar(); invalidate();
}
let reach = null;                                       // a finger on one of the pieces along the bottom
$('handList').addEventListener('pointerdown', e => { sound.wake(); if (e.target._g) reach = { id: e.pointerId, g: e.target._g, el: e.target, x: e.clientX, y: e.clientY }; });
$('handList').addEventListener('touchmove', e => { if (mode === 'drag') e.preventDefault(); }, { passive: false });
function reaching(e) {
  if (!reach || e.pointerId !== reach.id || reach.y - e.clientY < 14) return;
  const g = reach.g, x = spot(e)[0], y = spot(e)[1];
  reach.el.style.visibility = 'hidden'; reach = null;
  landAll(); release(g); picking = false;
  centreOn(g, view.x + x / view.s, view.y + y / view.s);
  const f = { id: e.pointerId, x, y, x0: x, y0: y, t0: clock(), kind: e.pointerType };
  fingers.clear(); fingers.set(f.id, f);
  startDrag(g, f, x, y);
}
function reached(e) {
  if (!reach || e.pointerId !== reach.id) return;
  const g = reach.g, still = Math.hypot(e.clientX - reach.x, e.clientY - reach.y) < 12;
  reach = null;
  if (still) { picking = false; putDown(g, view.x + SW / 2 / view.s, view.y + (SH - inset) / 2 / view.s); }
}

/* ===================== the finished picture, to look at ===================== */
const cover = { x: 0, y: 0, w: 300, pts: new Map(), base: null };
function placeCover() {
  const el = $('cover'), h = cover.w * P.h / P.w;
  cover.x = clamp(cover.x, 60 - cover.w, SW - 60); cover.y = clamp(cover.y, 0, SH - 60);
  el.style.width = cover.w + 'px'; el.style.height = h + 'px'; el.style.left = cover.x + 'px'; el.style.top = cover.y + 'px';
}
function toggleCover(on) {
  $('cover').hidden = !on;
  if (on) {
    let m = P.mips[0];
    for (const q of P.mips) if (q.c.width >= 1200) m = q;
    const c = $('coverPic');
    c.width = m.c.width; c.height = m.c.height; c.getContext('2d').drawImage(m.c, 0, 0);
    cover.w = Math.min(SW * .5, (SH * .62) * P.w / P.h); cover.x = (SW - cover.w) / 2; cover.y = (SH - cover.w * P.h / P.w) / 2;
    placeCover();
  }
  updateBar();
}
function coverBase() {
  const q = Array.from(cover.pts.values());
  cover.base = q.length === 2 ? { d: Math.max(30, Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y)), w: cover.w } : null;
}
$('coverPic').addEventListener('pointerdown', e => { if (cover.pts.size < 2) { cover.pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); coverBase(); } });
window.addEventListener('pointermove', e => {
  const f = cover.pts.get(e.pointerId);
  if (!f) return;
  const n = cover.pts.size, dx = e.clientX - f.x, dy = e.clientY - f.y;
  f.x = e.clientX; f.y = e.clientY;
  cover.x += dx / n; cover.y += dy / n;
  if (cover.base) {
    const q = Array.from(cover.pts.values()), w = clamp(cover.base.w * Math.hypot(q[0].x - q[1].x, q[0].y - q[1].y) / cover.base.d, 180, SW * 2);
    const mx = (q[0].x + q[1].x) / 2 - stageX, my = (q[0].y + q[1].y) / 2 - stageY, k = w / cover.w;
    cover.x = mx - (mx - cover.x) * k; cover.y = my - (my - cover.y) * k; cover.w = w;
  }
  placeCover();
});
for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, e => { if (cover.pts.delete(e.pointerId)) coverBase(); });
$('coverPic').addEventListener('touchmove', e => e.preventDefault(), { passive: false });

/* ===================== sound ===================== */
const sound = {
  ac: null, bufs: {},
  wake() {
    if (!prefs.sound) return;
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!this.ac && C) this.ac = new C();
      if (this.ac && this.ac.state !== 'running') this.ac.resume();
    } catch (e) { this.ac = null; }
  },
  make(name, secs, fn) {
    if (this.bufs[name]) return this.bufs[name];
    const rate = this.ac.sampleRate, b = this.ac.createBuffer(1, Math.ceil(rate * secs), rate);
    fn(b.getChannelData(0), rate);
    return (this.bufs[name] = b);
  },
  play(name, secs, vol, fn) {
    if (!prefs.sound || !this.ac || this.ac.state !== 'running') return;
    const s = this.ac.createBufferSource(), g = this.ac.createGain();
    s.buffer = this.make(name, secs, fn); g.gain.value = vol;
    s.connect(g); g.connect(this.ac.destination); s.start();
  },
  click() { this.play('click', .12, .8, (d, r) => { for (let i = 0; i < d.length; i++) { const t = i / r; d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 700) * .5 + Math.sin(t * 1300) * Math.exp(-t * 60) * .5 + Math.sin(t * 8200) * Math.exp(-t * 240) * .25; } }); },
  lift() { this.play('lift', .06, .3, (d, r) => { for (let i = 0; i < d.length; i++) { const t = i / r; d[i] = Math.sin(t * 3300) * Math.exp(-t * 90) * .6; } }); },
  clap() {
    this.play('clap', 3.8, .5, (d, r) => {
      for (let k = 0; k < 420; k++) {
        const u = Math.random(), at = (u * 3.6 * r) | 0, v = (.15 + Math.random() * .4) * Math.min(1, u * 8) * Math.min(1, (1 - u) * 2.2), n = (.016 * r) | 0;
        let last = 0;
        for (let i = 0; i < n && at + i < d.length; i++) { const w = Math.random() * 2 - 1; last = last * .55 + w * .45; d[at + i] += last * v * Math.exp(-i / (.0035 * r)); }
      }
    });
  }
};

/* ===================== clock and saving ===================== */
let paused = false, lastTick = clock(), saveTimer = 0;
const showTime = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s % 60 < 10 ? '0' : '') + s % 60; };
setInterval(() => {
  const t = clock(), dt = t - lastTick;
  lastTick = t;
  if (!P || !atlas || paused || P.done || document.hidden || !$('sheet').hidden) return;
  P.ms += Math.min(dt, 2000);
  $('clock').textContent = showTime(P.ms);
}, 1000);
function setPaused(on) { paused = on && !!P && !P.done; $('paused').hidden = !paused; if (!paused) lastTick = clock(); }

const joinedShare = () => Math.round(100 * (P.n - P.order.length) / Math.max(1, P.n - 1));
function saveNow(later) {
  clearTimeout(saveTimer); saveTimer = 0;
  if (!P || !atlas || unsaved[P.pic]) return;
  if (later && (glide || flight || coast)) { saveSoon(); return; }   // let everything finish moving first
  if (glide) landAll();
  const r = v => Math.round(v * 10) / 10, at = drag ? { g: drag.g, x: drag.fx, y: drag.fy } : null;
  const ok = store.set('game.' + P.id, {
    v: 1, id: P.id, pic: P.pic, name: P.name, cols: P.cols, rows: P.rows, seed: P.seed, rotate: P.rotate, w: P.w, h: P.h, W: r(P.W), H: r(P.H),
    ms: Math.round(P.ms), done: P.done, edges: P.edgesOnly, fresh: P.fresh, view: [r(view.x), r(view.y), view.s, atFit()], hand: P.hand.map(g => g.list[0]),
    g: P.order.map(g => [r(at && at.g === g ? at.x : g.x), r(at && at.g === g ? at.y : g.y), g.r, g.moved ? 1 : 0].concat(g.list))
  });
  if (!ok) { toast('This iPad would not save the puzzle. Is private browsing on?'); return; }
  let all = (store.get('games') || []).filter(q => q.id !== P.id);
  all.unshift({ id: P.id, pic: P.pic, name: P.name, n: P.n, share: joinedShare(), t: Date.now(), done: P.done });
  while (all.length > 12) {                              // forget finished puzzles first, then the oldest
    const old = all.filter(g => g.done && g.id !== P.id).pop() || all[all.length - 1];
    store.del('game.' + old.id); all = all.filter(g => g !== old);
  }
  store.set('games', all); store.set('last', P.id);
}
function saveSoon() { if (!saveTimer) saveTimer = setTimeout(() => saveNow(true), 350); }
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = clock(); if (drag) { drag.last = fingers.get(drag.id); fingers.clear(); endDrag(); } fingers.clear(); mode = 'idle'; press = null; saveNow(); return; }
  lastTick = clock();
  if (P && atlas && clock() - hiddenAt > 15000 && blank()) openSaved(P.id);   // iPads can wipe drawings in the background
  invalidate();
});
window.addEventListener('pagehide', () => saveNow());
function blank() {
  try { return P.mips[0].c.getContext('2d').getImageData(2, 2, 1, 1).data[3] === 0; } catch (e) { return false; }
}

/* ===================== opening puzzles ===================== */
function busy(text, share) { $('busy').hidden = !text; if (text) { $('busyText').textContent = text; $('busyBar').style.width = Math.round((share || 0) * 100) + '%'; } }
async function openPuzzle(spec, saved) {
  closeSheet(); setPaused(false); toggleCoverOff(); $('done').hidden = true;
  busy('Getting the picture ready', .04);
  if (P) { saveNow(); const old = P; P = null; dropAtlas(); old.mips.forEach(m => free(m.c)); }
  picking = false; fingers.clear(); mode = 'idle'; drag = press = flight = coast = glide = flash = null;
  await pause();
  try {
    const pic = await pictureCanvas(spec.pic, saved && saved.w, saved && saved.h), p = newPuzzle(spec, pic);
    P = p; inset = 0;
    if (saved) {
      p.W = saved.W; p.H = saved.H; p.ms = saved.ms; p.done = saved.done; p.edgesOnly = saved.edges; p.fresh = !!saved.fresh;
      for (const g of saved.g) addGroup(p, g.slice(4), g[0], g[1], g[2]).moved = !!g[3];
      for (const i of saved.hand || []) { p.of[i].hand = true; p.hand.push(p.of[i]); }
      // every piece must be there exactly once, or the save is not trusted
      if (p.order.reduce((s, g) => s + g.list.length, 0) !== p.n || p.of.filter(Boolean).length !== p.n) throw new Error('That saved puzzle is damaged.');
      p.order.forEach(g => measure(p, g));
      if (saved.view[3]) Object.assign(view, fitView()); else { view.x = saved.view[0]; view.y = saved.view[1]; view.s = clamp(saved.view[2], fitScale(p), maxScale()); clampView(view); }
    } else scatter(p);
    $('clock').textContent = showTime(p.ms);
    await makeSprites(p, f => busy('Cutting ' + commas(p.n) + ' pieces', .06 + f * .94));
    scene++; showHand();
    if (saved && saved.view[3]) Object.assign(view, fitView());
    busy(''); updateBar(); saveNow(); invalidate();
    if (!prefs.hinted) $('hint').hidden = false;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) {
    busy(''); P = null; dropAtlas(); invalidate();
    toast(e.message || 'That did not work.'); choosePicture();
  }
}
function openSaved(id) {
  const s = store.get('game.' + id);
  if (!s) return false;
  openPuzzle(s, s);
  return true;
}
function finished() {
  const g = P.order[0], b = boxOf(g), mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2;
  P.done = true; picking = false; sound.clap();
  $('doneText').textContent = P.name + ', ' + commas(P.n) + ' pieces, in ' + showTime(P.ms) + '.';
  $('done').hidden = false; toggleCoverOff(); showHand(); landAll();
  if (g.r) { g.r = 0; centreOn(g, mx, my); }
  const shape = SW / (SH - inset - safe);
  let W = P.w * 1.06, H = P.h * 1.06;
  if (W / H < shape) W = H * shape; else H = W / shape;
  g.x += W / 2 - mx; g.y += H / 2 - my; view.x += W / 2 - mx; view.y += H / 2 - my; P.W = W; P.H = H;
  scene++; saveNow(); fly(fitView(), 900);
  if (!calm) confetti();
}
function confetti() {
  const c = $('party'), x = c.getContext('2d'), k = dpr, W = c.width = innerWidth * k, H = c.height = innerHeight * k, t0 = clock();
  const bits = Array.from({ length: 170 }, () => ({ x: Math.random() * W, y: -Math.random() * H * .6, v: (.16 + Math.random() * .2) * k, s: (7 + Math.random() * 9) * k, a: Math.random() * 7, w: (Math.random() - .5) * .01, c: ['#ffd23f', '#ee4266', '#3bceac', '#0ead69', '#ffffff', '#5aa9ff'][(Math.random() * 6) | 0] }));
  c.hidden = false;
  (function fall(last) {
    const t = clock(), dt = Math.min(40, t - last);
    x.clearRect(0, 0, W, H);
    for (const b of bits) { b.y += b.v * dt; b.a += b.w * dt; x.save(); x.translate(b.x + Math.sin(b.a * 2) * 14 * k, b.y); x.rotate(b.a); x.fillStyle = b.c; x.fillRect(-b.s / 2, -b.s / 3, b.s, b.s * .66); x.restore(); }
    if (t - t0 < 6500) requestAnimationFrame(() => fall(t)); else c.hidden = true;
  })(t0);
}

/* ===================== screens ===================== */
let toastTimer = 0;
function toast(text) { const t = $('toast'); t.textContent = text; t.className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, 3600); }
function hideHint(done) { if (!$('hint').hidden) { $('hint').hidden = true; prefs.hinted = true; savePrefs(); } if (done) sound.wake(); }
function openSheet(id) {
  document.querySelectorAll('#sheet .card').forEach(c => { c.hidden = c.id !== id; });
  $('sheet').hidden = false;
  document.querySelectorAll('#sheet [data-close]').forEach(b => { b.hidden = !P; });
  const body = $(id).querySelector('.body'); if (body) body.scrollTop = 0;
}
function closeSheet() { $('sheet').hidden = true; lastTick = clock(); }
function toggleCoverOff() { $('cover').hidden = true; cover.pts.clear(); }
function updateBar() {
  const on = (id, v) => $(id).setAttribute('aria-pressed', v ? 'true' : 'false'), done = !!P && !P.edgesOnly && borderDone();
  on('bPick', picking); on('bEdges', !!P && P.edgesOnly); on('bPic', !$('cover').hidden);
  $('edgesLabel').textContent = done ? 'Tidy' : 'Edges';
}
function sizesFor(w, h) {                               // every grid that gives nearly square pieces
  const best = new Map();
  for (let rows = 2; rows <= 90; rows++) for (const cols of [Math.floor(rows * w / h), Math.ceil(rows * w / h)]) {
    const n = rows * cols, off = Math.abs(Math.log((w / cols) / (h / rows)));
    if (cols < 2 || n < 6 || n > MAXN || off > .17) continue;
    if (!best.has(n) || best.get(n).off > off) best.set(n, { n, cols, rows, off });
  }
  return Array.from(best.values()).sort((a, b) => a.n - b.n);
}
const nearest = (list, n) => list.reduce((a, b) => (Math.abs(Math.log(b.n / n)) < Math.abs(Math.log(a.n / n)) ? b : a));
const QUICK = [24, 48, 108, 204, 300, 494, 735, 1036, 1500, 2000, 3000, 5000];
const plan = { pic: null, sizes: [], size: null };

function tile(p) {
  const b = document.createElement('button'), im = document.createElement('img'), s = document.createElement('span');
  b.type = 'button'; im.src = thumbOf(p); im.alt = ''; im.loading = 'lazy'; s.textContent = p.name;
  b.appendChild(im); b.appendChild(s);
  b.onclick = () => chooseSize(p);
  return b;
}
function choosePicture() {
  const box = $('pics');
  box.textContent = '';
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'add'; add.id = 'addPhoto';
  add.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Use my own photo</span>';
  add.onclick = () => $('photo').click();
  box.appendChild(add);
  mine.concat(LAND).forEach(p => box.appendChild(tile(p)));
  $('homeTip').hidden = !(navigator.standalone === false && navigator.maxTouchPoints > 1);
  openSheet('cPics');
}
function chooseSize(p) {
  plan.pic = p; plan.sizes = sizesFor(p.w, p.h); plan.size = nearest(plan.sizes, prefs.count);
  $('bigPic').src = thumbOf(p); $('bigName').textContent = p.name;
  const box = $('sizes'), seen = {};
  box.textContent = '';
  for (const q of QUICK) {
    const s = nearest(plan.sizes, q);
    if (seen[s.n]) continue;
    seen[s.n] = 1;
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = commas(s.n); b._n = s.n;
    b.onclick = () => { plan.size = s; showSize(); };
    box.appendChild(b);
  }
  const drop = $('dropPhoto');
  drop.hidden = !mine.some(m => m.id === p.id); drop.className = ''; drop.textContent = 'Remove this photo';
  drop.onclick = async () => {
    if ((store.get('games') || []).some(g => g.pic === p.id && !g.done)) { toast('This photo is in an unfinished puzzle. Delete that puzzle first.'); return; }
    if (drop.className !== 'sure') { drop.className = 'sure'; drop.textContent = 'Remove it?'; return; }
    try { await photos('readwrite', s => s.delete(p.id)); } catch (e) { /* it was never stored */ }
    delete unsaved[p.id]; mine = mine.filter(m => m.id !== p.id); choosePicture();
  };
  $('turn').checked = prefs.turn;
  showSize(); openSheet('cSize');
}
function showSize() {
  $('count').textContent = commas(plan.size.n) + ' pieces';
  Array.from($('sizes').children).forEach(b => b.setAttribute('aria-pressed', b._n === plan.size.n ? 'true' : 'false'));
}
function stepSize(d) { const k = plan.sizes.indexOf(plan.size) + d; if (plan.sizes[k]) { plan.size = plan.sizes[k]; showSize(); } }
function showSaved() {
  const box = $('savedList'), all = (store.get('games') || []).filter(g => !g.done);
  box.textContent = '';
  if (!all.length) { const p = document.createElement('p'); p.textContent = 'No unfinished puzzles yet.'; box.appendChild(p); }
  for (const g of all) {
    const row = document.createElement('div'), im = document.createElement('img'), d = document.createElement('div'), go = document.createElement('button'), del = document.createElement('button'), info = about(g.pic);
    row.className = 'saved'; im.alt = ''; if (info) im.src = thumbOf(info);
    d.textContent = g.name; const s = document.createElement('small'); s.textContent = commas(g.n) + ' pieces, ' + g.share + '% joined'; d.appendChild(s);
    go.type = del.type = 'button'; go.className = 'keep'; go.textContent = 'Continue'; del.textContent = 'Delete';
    go.onclick = () => { if (P && P.id === g.id) closeSheet(); else openSaved(g.id); };
    del.onclick = () => {
      if (del.className !== 'sure') { del.className = 'sure'; del.textContent = 'Delete it?'; return; }
      store.del('game.' + g.id); store.set('games', (store.get('games') || []).filter(q => q.id !== g.id));
      if (P && P.id === g.id) { const old = P; P = null; dropAtlas(); old.mips.forEach(m => free(m.c)); store.del('last'); invalidate(); choosePicture(); } else showSaved();
    };
    row.appendChild(im); row.appendChild(d); row.appendChild(go); row.appendChild(del); box.appendChild(row);
  }
  openSheet('cSaved');
}
function useTable(id) {
  const t = TABLES.find(q => q.id === id) || TABLES[0];
  prefs.table = t.id; savePrefs();
  document.documentElement.style.setProperty('--bar', t.bar);
  document.querySelector('meta[name="theme-color"]').content = t.bar;
  Array.from($('tables').children).forEach(b => b.setAttribute('aria-pressed', b._id === t.id ? 'true' : 'false'));
  scene++; invalidate();
}
function zoomBy(k) { if (P) { landAll(); hideHint(false); fly(viewAt(SW / 2, (SH - inset) / 2, view.s * k), 180); saveSoon(); } }

/* buttons */
$('bMenu').onclick = () => { $('mSaved').disabled = !(store.get('games') || []).some(g => !g.done); $('mTidy').disabled = !P; $('mSound').textContent = 'Sound: ' + (prefs.sound ? 'on' : 'off'); openSheet('cMenu'); };
$('bPick').onclick = () => { if (!P) return; picking = !picking; showHand(); };
$('bEdges').onclick = toggleEdges;
$('bPic').onclick = () => { if (P) toggleCover($('cover').hidden); };
$('coverClose').onclick = () => toggleCover(false);
$('bIn').onclick = () => zoomBy(1.6);
$('bOut').onclick = () => zoomBy(1 / 1.6);
$('bFit').onclick = () => { if (P) { landAll(); fly(fitView(), 300); saveSoon(); } };
$('bTime').onclick = () => setPaused(true);
$('paused').onclick = () => setPaused(false);
$('bHelp').onclick = () => openSheet('cHelp');
$('hintOk').onclick = () => hideHint(true);
$('handDrop').onclick = putAllDown;
$('mNew').onclick = choosePicture;
$('mSaved').onclick = showSaved;
$('mTidy').onclick = () => { closeSheet(); tidy(); };
$('mSound').onclick = () => { prefs.sound = !prefs.sound; savePrefs(); $('mSound').textContent = 'Sound: ' + (prefs.sound ? 'on' : 'off'); sound.wake(); setTimeout(() => sound.click(), 120); };
$('sizeBack').onclick = choosePicture;
$('less').onclick = () => stepSize(-1);
$('more').onclick = () => stepSize(1);
$('doneNew').onclick = choosePicture;
$('start').onclick = () => {
  prefs.count = plan.size.n; prefs.turn = $('turn').checked; savePrefs();
  openPuzzle({ id: 'p' + Date.now(), pic: plan.pic.id, name: plan.pic.name, cols: plan.size.cols, rows: plan.size.rows, seed: (Math.random() * 4294967296) >>> 0, rotate: prefs.turn }, null);
};
$('photo').onchange = async () => {
  const f = $('photo').files[0];
  $('photo').value = '';
  if (!f) return;
  busy('Opening your photo', .3);
  try { const p = await addPhoto(f); busy(''); chooseSize(p); } catch (e) { busy(''); toast('That picture could not be opened. Please try another one.'); }
};
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = closeSheet; });
$('sheet').addEventListener('click', e => { if (e.target === $('sheet') && P) closeSheet(); });
window.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (!$('sheet').hidden && P) closeSheet(); setPaused(false); }
  else if (!$('sheet').hidden) return;
  else if (e.key === '+' || e.key === '=') zoomBy(1.6);
  else if (e.key === '-') zoomBy(1 / 1.6);
  else if (e.key === '0') $('bFit').onclick();
});
const root = document.documentElement, goFull = root.requestFullscreen || root.webkitRequestFullscreen;
// not on an iPad: swiping down there leaves full screen, and the Home Screen icon is full screen already
if (goFull && !('standalone' in navigator && navigator.maxTouchPoints > 1) && !(window.matchMedia && matchMedia('(display-mode: standalone)').matches)) {
  $('bFull').hidden = false;
  $('bFull').onclick = () => {
    if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else { const r = goFull.call(root); if (r && r.catch) r.catch(() => {}); }
  };
}
let sizeTimer = 0;
const resizeSoon = () => { resize(); clearTimeout(sizeTimer); sizeTimer = setTimeout(resize, 350); };
window.addEventListener('resize', resizeSoon);
window.addEventListener('orientationchange', resizeSoon);

/* ===================== start ===================== */
TABLES.forEach(t => { const b = document.createElement('button'); b.type = 'button'; b._id = t.id; b.style.background = t.top; b.setAttribute('aria-label', t.name); b.onclick = () => useTable(t.id); $('tables').appendChild(b); });
LAND.forEach(p => {
  const li = document.createElement('li'), a = document.createElement('a'), l = document.createElement('a');
  a.href = p.page; a.textContent = p.name; l.href = p.licUrl; l.textContent = p.lic;
  for (const q of [a, l]) { q.target = '_blank'; q.rel = 'noopener'; }
  li.appendChild(a); li.appendChild(document.createTextNode(', by ' + p.by + ' (')); li.appendChild(l); li.appendChild(document.createTextNode(')'));
  $('credits').appendChild(li);
});
useTable(prefs.table);
resize();
(async () => {
  try { mine = ((await photos('readonly', s => s.getAll())) || []).map(p => ({ id: p.id, name: p.name, w: p.w, h: p.h, thumb: p.thumb })).reverse(); } catch (e) { mine = []; }
  const last = store.get('last'), g = last && store.get('game.' + last);
  if (!(g && !g.done && openSaved(last))) choosePicture();
})();

if ('serviceWorker' in navigator && /^https:|^http:\/\/(127\.0\.0\.1|localhost)/.test(location.href)) navigator.serviceWorker.register('sw.js').catch(() => {});

// a way in for the automatic tests, only when run on the computer it was built on
if (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) {
  window.JIG = { view, prefs, store, get P() { return P; }, get atlas() { return atlas; }, get mode() { return mode; }, get wanting() { return wanting.length; }, get inset() { return inset; }, get busyNow() { return !!(flight || coast || glide || flash || drag); }, size: () => ({ SW, SH, stageX, stageY, dpr }), fitScale: () => fitScale(P), maxScale, closeScale, boxOf, away, isEdge, pick, openPuzzle, openSaved, saveNow, sizesFor, nearest, addPhoto, chooseSize, borderDone, tidy, toggleEdges, landAll, paint, invalidate, LAND };
}
})();
