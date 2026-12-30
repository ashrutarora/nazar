import { frameTimes } from './mp4.js';
import { frameAt, seekPoint, evenTimes, rateOf, toClock, toFile, span, angle, dist, nearSegment, clock, length } from './core.js';

const $ = (s) => document.querySelector(s);
const COLOURS = [['Yellow', '#ffd23f'], ['White', '#ffffff'], ['Blue', '#4fe0ff'], ['Pink', '#ff7ab8']];
const POINTS = { line: 2, arrow: 2, ruler: 2, circle: 2, angle: 3, text: 1 };
const NAMES = { line: 'Line', arrow: 'Arrow', ruler: 'Length', circle: 'Circle', angle: 'Angle', text: 'Note', free: 'Drawing' };
const HINTS = {
  angle: ['Press on the joint', 'Now one end of the angle', 'Now the other end'],
  line: ['Drag to draw a line'], arrow: ['Drag towards what matters'], circle: ['Drag out from the centre'], free: ['Draw on the picture'], ruler: ['Drag along what you want to measure'], text: ['Tap where the note goes'],
};
const SPEEDS = [0.1, 0.25, 0.5, 1];

const view = $('#view'), ctx = view.getContext('2d');
let clips = [], active = 0, tool = 'move', colour = COLOURS[0][1], layout = 'side', fade = 0.5;
let linked = true, now = 0, playing = false, speed = 0.25, repeat = true, part = null;
let sel = null, draft = null, undo = [], recorder = null, pointer = null, dirty = true;

/* ---------- opening videos ---------- */

const toast = (text, ms = 5000) => { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms); };
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } } };

function keep(c) {
  store.set(c.key, { at: Date.now(), mark: c.mark, filmed: c.filmed, flip: c.flip, scale: c.scale, items: c.items, guess: c.exact ? 0 : c.rate });
}
function forgetOld() {
  try {
    const all = Object.keys(localStorage).filter((k) => k.startsWith('nazar:')).map((k) => [k, store.get(k)?.at || 0]).sort((a, b) => b[1] - a[1]);
    for (const [k] of all.slice(60)) localStorage.removeItem(k);
  } catch { /* storage is off */ }
}

async function load(file) {
  const video = document.createElement('video');
  Object.assign(video, { muted: true, playsInline: true, preload: 'auto', src: URL.createObjectURL(file) });
  $('#videos').append(video);
  const drop = () => { URL.revokeObjectURL(video.src); video.remove(); };
  const ok = await new Promise((done) => { video.onloadeddata = () => done(true); video.onerror = () => done(false); setTimeout(() => done(video.readyState > 1), 20000); video.load(); });
  if (!ok || !video.videoWidth) { drop(); return null; }
  let duration = video.duration;
  if (!Number.isFinite(duration)) { // some recordings do not say how long they are until you look for the end
    await new Promise((done) => { video.ondurationchange = () => Number.isFinite(video.duration) && done(); video.currentTime = 1e7; setTimeout(done, 4000); });
    duration = Number.isFinite(video.duration) ? video.duration : video.currentTime;
  }
  const times = await frameTimes(file);
  const exact = !!times && Math.abs(times.at(-1) - duration) < Math.max(1, duration * 0.1);
  let key = `nazar:${file.name}|${file.size}|${file.lastModified || 0}`;
  if (clips.some((c) => c.key === key)) key += '#2';
  const old = store.get(key);
  const c = { file, name: file.name.replace(/\.[^.]+$/, ''), key, video, drop, duration, exact, w: video.videoWidth, h: video.videoHeight, i: 0, seen: 0, mark: 0, slow: 1, flip: false, scale: null, items: [], pan: { z: 1, x: 0, y: 0 } };
  c.times = exact ? times : evenTimes(duration, old?.guess || 30);
  c.rate = exact ? rateOf(times) : old?.guess || 30;
  c.filmed = c.rate;
  if (old) Object.assign(c, { mark: old.mark, filmed: old.filmed, flip: old.flip, scale: old.scale, items: old.items });
  c.slow = c.filmed / c.rate;
  video.onseeked = () => { c.busy = false; c.seen = c.aim; if (c.again) { c.again = false; seek(c, c.i); } dirty = true; };
  return c;
}

async function open(files, quiet) {
  files = [...files].filter((f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|mkv|avi)$/i.test(f.name));
  if (!files.length) { toast('That is not a video file.'); return; }
  stop();
  const before = clips.length;
  if (before >= 2) { toast('Two videos are open. Remove one first.'); return; }
  $('#hint').textContent = 'Opening…'; $('#intro-note').textContent = 'Opening…';
  for (const f of files.slice(0, 2 - before)) {
    const c = await load(f);
    if (!c) { toast(`This browser can’t play “${f.name}”. If it came from an iPhone, try Safari, or export it as “Most Compatible”.`, 9000); continue; }
    clips.push(c);
  }
  $('#intro-note').textContent = 'Your video stays on this device. There is no upload and no account.';
  if (!clips.length) { say(); return; }
  forgetOld();
  document.body.classList.remove('empty');
  active = clips.length - 1; part = null; sel = null; draft = null; undo = [];
  if (clips.length === 2 && before < 2) linked = false;
  if (clips.length === 1) { linked = true; }
  for (const c of clips) seek(c, c.i);
  now = toClock(clips[active], clips[active].times[clips[active].i]);
  if (!quiet && clips.length === 2) toast('Find the same moment in each video, then press “Line them up here”.', 8000);
  resize(); refresh();
}

function removeClip(n) {
  stop(); const [c] = clips.splice(n, 1); c.drop();
  active = 0; part = null; sel = null; draft = null; undo = []; linked = true;
  if (!clips.length) { document.body.classList.add('empty'); $('#panel').classList.remove('on'); $('#open').focus(); return; }
  layout = 'side'; go(toClock(clips[0], clips[0].times[clips[0].i])); refresh();
}

async function example() {
  $('#demo').disabled = true;
  try {
    const get = async (path, name) => { const r = await fetch(path); if (!r.ok) throw 0; return new File([await r.blob()], name, { type: 'video/mp4', lastModified: 1 }); };
    const two = await Promise.all([get('example/first-try.mp4', 'First try.mp4'), get('example/better.mp4', 'A better one.mp4')]);
    await open(two, true);
    if (clips.length < 2) return;
    const set = [[1.3, [[405.6, 492.5], [330, 712], [213.3, 372.3]]], [2.15, [[449.6, 513], [330, 712], [222.9, 520.9]]]];
    clips.forEach((c, n) => { c.mark = c.times[frameAt(c.times, set[n][0])]; if (!c.items.length) c.items = [{ type: 'angle', pts: set[n][1], colour: COLOURS[0][1], t: c.mark, stay: false }]; });
    linked = true; go(0); refresh();
  } catch { toast('The example could not be loaded. Check your connection.'); } finally { $('#demo').disabled = false; }
}

/* ---------- time ---------- */

function seek(c, i) {
  c.i = Math.max(0, Math.min(c.times.length - 1, i));
  if (c.busy) { c.again = true; return; }
  c.aim = c.i; c.busy = true;
  const t = Math.min(seekPoint(c.times, c.i, c.duration), c.duration - 1e-3);
  if (Math.abs(c.video.currentTime - t) < 1e-6) { c.busy = false; c.seen = c.i; dirty = true; } else c.video.currentTime = t;
}
const scope = () => (linked ? clips : [clips[active]]);
const limits = () => part || span(scope());
const place = (c, at) => frameAt(c.times, Math.max(0, Math.min(c.duration, toFile(c, at))));

function go(at) {
  const [a, b] = span(scope());
  now = Math.max(a, Math.min(b, at));
  for (const c of scope()) seek(c, place(c, now));
  paintTrack();
}
function step(n) {
  stop();
  const c = clips[active], i = c.i + n, inside = Math.abs(toFile(c, now) - c.times[c.i]) < 1.5 / c.rate;
  go(inside && i >= 0 && i < c.times.length ? toClock(c, c.times[i]) : now + n / (c.rate * c.slow));
}
function pick(n) {
  if (n === active) return;
  stop(); active = n; sel = null; draft = null;
  if (!linked) { part = null; now = toClock(clips[n], clips[n].times[clips[n].i]); }
  refresh();
}

let last = 0, lead = null;
function play() {
  if (playing) return;
  const [a, b] = limits();
  if (now >= b - 0.02 || now < a) go(a);
  playing = true; lead = null; last = performance.now(); sel = null; draft = null; refreshPlay(); say();
}
function stop() {
  if (!playing) return;
  playing = false;
  for (const c of clips) c.video.pause();
  // Settle on a whole frame, so the clock and the picture agree.
  const c = clips[active], t = toFile(c, now);
  if (t >= 0 && t <= c.duration) now = toClock(c, c.times[frameAt(c.times, t)]);
  for (const x of scope()) seek(x, place(x, now));
  refreshPlay(); paintTrack(); dirty = true;
}
const clampRate = (r) => Math.max(0.0625, Math.min(16, r));

function tick(stamp) {
  requestAnimationFrame(tick);
  if (playing) {
    // One video keeps the time and the other follows it. Changing speed makes Safari stutter,
    // so a video that gets ahead is held still for a moment instead.
    const live = scope(), runs = (c) => live.includes(c) && !c.video.paused && !c.busy && !c.video.ended;
    if (!runs(lead)) lead = live.find(runs);
    const late = lead && live.find((c) => c !== lead && runs(c) && (toClock(lead, lead.video.currentTime) - toClock(c, c.video.currentTime)) / speed > 0.025);
    if (late) lead = late;
    now = lead ? toClock(lead, lead.video.currentTime) : now + (stamp - last) / 1000 * speed;
    const [a, b] = limits();
    if (now >= b - 1e-3) {
      if (repeat) { for (const c of live) c.video.pause(); now = a; for (const c of live) seek(c, place(c, a)); }
      else { now = b; stop(); }
    }
    if (playing) for (const c of live) {
      const t = toFile(c, now), base = clampRate(speed * c.slow), v = c.video;
      if (t < 0 || t >= c.duration - 1e-3) { if (!v.paused) v.pause(); continue; }
      if (c.busy) continue;
      const ahead = (v.currentTime - t) / base; // in seconds on your watch
      if (v.paused) {
        if (Math.abs(ahead) > 0.3) { seek(c, frameAt(c.times, t)); continue; }
        if (ahead > 0.004) continue;
        if (v.playbackRate !== base) v.playbackRate = base;
        v.play().catch(() => {}); continue;
      }
      if (v.playbackRate !== base) v.playbackRate = base;
      if (c !== lead && ahead > 0.025) v.pause();
      c.i = c.seen = frameAt(c.times, v.currentTime);
    }
    dirty = true; paintHead();
  }
  last = stamp;
  if (dirty) { dirty = false; paint(ctx, view.width, view.height, view.width / view.clientWidth || 1, true); }
  if (recorder) recorder.frame();
}

/* ---------- the picture ---------- */

function panes(W, H, u) {
  if (!clips.length) return [];
  if (clips.length === 1 || layout === 'over') return clips.map((c) => box(c, 0, 0, W, H));
  const gap = 4 * u, [a, b] = clips, ar = (c) => c.w / c.h;
  // Pictures share one height side by side, or one width when stacked. Use whichever shows them larger.
  const rowH = Math.min(H, (W - gap) / (ar(a) + ar(b))), colW = Math.min(W, (H - gap) / (1 / ar(a) + 1 / ar(b)));
  if (rowH * rowH * (ar(a) + ar(b)) >= colW * colW * (1 / ar(a) + 1 / ar(b))) {
    const cut = (W - gap) * ar(a) / (ar(a) + ar(b));
    return [box(a, 0, 0, cut, H), box(b, cut + gap, 0, W - gap - cut, H)];
  }
  const cut = (H - gap) * (1 / ar(a)) / (1 / ar(a) + 1 / ar(b));
  return [box(a, 0, 0, W, cut), box(b, 0, cut + gap, W, H - gap - cut)];
}
function box(c, x, y, w, h) { return { c, x, y, w, h, s: Math.min(w / c.w, h / c.h) * c.pan.z }; }
const out = (p, [x, y]) => [p.x + p.w / 2 + ((p.c.flip ? p.c.w - x : x) - p.c.w / 2 + p.c.pan.x) * p.s, p.y + p.h / 2 + (y - p.c.h / 2 + p.c.pan.y) * p.s];
const back = (p, [X, Y]) => { const x = (X - p.x - p.w / 2) / p.s + p.c.w / 2 - p.c.pan.x; return [p.c.flip ? p.c.w - x : x, (Y - p.y - p.h / 2) / p.s + p.c.h / 2 - p.c.pan.y]; };

const isOn = (c, it) => {
  if (it.stay || it === draft?.it) return true;
  const f = frameAt(c.times, it.t);
  if (!playing || linked === false && c !== clips[active]) return f === c.seen;
  const ago = (c.times[c.seen] - c.times[f]) / (speed * c.slow); // drawings linger for half a second while playing
  return ago >= 0 && ago < 0.5;
};

function paint(g, W, H, u, editing) {
  g.fillStyle = '#14100f'; g.fillRect(0, 0, W, H);
  const all = panes(W, H, u);
  all.forEach((p, n) => {
    const { c } = p;
    g.save(); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip();
    g.globalAlpha = layout === 'over' && n === 1 ? fade : 1;
    const [x, y] = out(p, [c.flip ? c.w : 0, 0]);
    g.save(); g.translate(x, y); if (c.flip) { g.translate(c.w * p.s, 0); g.scale(-1, 1); }
    try { g.drawImage(c.video, 0, 0, c.w * p.s, c.h * p.s); } catch { /* not ready yet */ }
    g.restore(); g.restore();
  });
  all.forEach((p, n) => { // drawings go above both pictures, so the see-through setting never fades them
    const { c } = p;
    g.save(); g.beginPath(); g.rect(p.x, p.y, p.w, p.h); g.clip();
    for (const it of c.items) if (isOn(c, it)) drawItem(g, p, it, u, editing && sel?.it === it);
    if (draft && draft.c === c) drawItem(g, p, draft.it, u, false);
    if (!editing && pointer && pointer.c === c) { const [px, py] = out(p, pointer.at); g.lineWidth = 3 * u; g.strokeStyle = '#ffd23f'; g.beginPath(); g.arc(px, py, 14 * u, 0, 7); g.stroke(); }
    if (layout !== 'over' || n === active) {
      const cur = c.times[c.seen];
      const [ex, ey] = out(p, [c.flip ? c.w : 0, c.h]);
      label(g, clock(toClock(c, cur)), Math.max(p.x, ex) + 10 * u, Math.min(p.y + p.h, ey) - 10 * u, u, '#fff', 'left', 'bottom');
    }
    g.restore();
    if (editing && all.length > 1 && layout === 'side' && n === active) { g.strokeStyle = '#ffd23f'; g.lineWidth = 2 * u; g.strokeRect(p.x + u, p.y + u, p.w - 2 * u, p.h - 2 * u); }
  });
}

function label(g, text, x, y, u, col, ax = 'left', ay = 'bottom', size = 16) {
  g.font = `650 ${size * u}px Saira, sans-serif`;
  const w = g.measureText(text).width + 14 * u, h = (size + 10) * u;
  const X = ax === 'center' ? x - w / 2 : x, Y = ay === 'bottom' ? y - h : ay === 'middle' ? y - h / 2 : y;
  g.fillStyle = 'rgb(20 16 15 / .82)'; g.beginPath(); g.roundRect(X, Y, w, h, 5 * u); g.fill();
  g.fillStyle = col; g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillText(text, X + 7 * u, Y + h / 2 + u);
  return [X, Y, w, h];
}

function drawItem(g, p, it, u, chosen) {
  const q = it.pts.map((pt) => out(p, pt)), c = p.c;
  g.lineCap = g.lineJoin = 'round';
  const path = (f, w = 3) => { g.beginPath(); f(); g.strokeStyle = 'rgb(0 0 0 / .55)'; g.lineWidth = (w + 2.5) * u; g.stroke(); g.strokeStyle = it.colour; g.lineWidth = w * u; g.stroke(); };
  const poly = (...a) => () => a.forEach((v, i) => (i ? g.lineTo(...v) : g.moveTo(...v)));
  const [a, b, d] = q;
  it.box = null;
  if (it.type === 'text') it.box = label(g, it.text, a[0], a[1], u, it.colour, 'left', 'middle', 18);
  else if (it.type === 'free') { if (q.length > 1) path(poly(...q)); }
  else if (!b) { g.fillStyle = it.colour; g.beginPath(); g.arc(...a, 5 * u, 0, 7); g.fill(); }
  else if (it.type === 'line') path(poly(a, b));
  else if (it.type === 'arrow') {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]), r = Math.min(18 * u, dist(a, b) / 2), wing = (k) => [b[0] - r * Math.cos(t + k), b[1] - r * Math.sin(t + k)];
    path(() => { poly(a, b)(); g.moveTo(...wing(0.5)); g.lineTo(...b); g.lineTo(...wing(-0.5)); });
  } else if (it.type === 'circle') path(() => g.arc(...a, dist(a, b), 0, 2 * Math.PI));
  else if (it.type === 'ruler') {
    const t = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2, k = 8 * u, end = (e) => { g.moveTo(e[0] - k * Math.cos(t), e[1] - k * Math.sin(t)); g.lineTo(e[0] + k * Math.cos(t), e[1] + k * Math.sin(t)); };
    path(() => { poly(a, b)(); end(a); end(b); });
    const text = length(dist(it.pts[0], it.pts[1]), c.scale);
    if (text) label(g, text, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, u, it.colour, 'center', 'middle');
  } else if (it.type === 'angle') {
    path(d ? poly(b, a, d) : poly(a, b));
    if (d) {
      const t1 = Math.atan2(b[1] - a[1], b[0] - a[0]), t2 = Math.atan2(d[1] - a[1], d[0] - a[0]);
      const turn = Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1)), r = Math.min(34 * u, dist(a, b) * 0.6, dist(a, d) * 0.6), m = t1 + turn / 2;
      path(() => g.arc(...a, r, t1, t2, turn < 0), 2);
      const far = r + 30 * u;
      label(g, `${Math.round(angle(...it.pts))}°`, a[0] + far * Math.cos(m), a[1] + far * Math.sin(m), u, it.colour, 'center', 'middle', 18);
    }
  }
  if (chosen && it.type !== 'free') for (const h of q) { g.beginPath(); g.arc(...h, 7 * u, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2 * u; g.strokeStyle = '#14100f'; g.stroke(); }
}

function resize() {
  const r = $('#stage').getBoundingClientRect(), k = Math.min(3, devicePixelRatio || 1);
  view.width = Math.max(1, Math.round(r.width * k)); view.height = Math.max(1, Math.round(r.height * k)); dirty = true;
}
new ResizeObserver(resize).observe($('#stage'));

/* ---------- drawing with a mouse, pen or finger ---------- */

const scr = (e) => { const r = view.getBoundingClientRect(), k = view.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
const unit = () => view.width / view.clientWidth || 1;
const layoutNow = () => panes(view.width, view.height, unit());
function paneAt(P) {
  const all = layoutNow();
  if (layout === 'over' || all.length === 1) return all[Math.min(active, all.length - 1)];
  return all.find((p) => P[0] >= p.x && P[0] <= p.x + p.w && P[1] >= p.y && P[1] <= p.y + p.h) || all[active];
}
function hit(p, P, touch) {
  const u = unit(), near = (touch ? 22 : 11) * u;
  const shown = p.c.items.filter((it) => isOn(p.c, it));
  if (sel && shown.includes(sel.it)) shown.push(sel.it); // the chosen one wins
  for (const it of shown.reverse()) {
    const q = it.pts.map((x) => out(p, x));
    if (it.type !== 'free' && it.type !== 'text') { const h = q.findIndex((x) => dist(x, P) < near); if (h >= 0) return { it, h }; }
    const [a, b, d] = q;
    let on = false;
    if (it.type === 'text') on = it.box && P[0] >= it.box[0] && P[0] <= it.box[0] + it.box[2] && P[1] >= it.box[1] && P[1] <= it.box[1] + it.box[3];
    else if (it.type === 'free') on = q.some((x, i) => i && nearSegment(P, q[i - 1], x) < near);
    else if (it.type === 'circle') on = Math.abs(dist(a, P) - dist(a, b)) < near;
    else on = nearSegment(P, a, b) < near || (d && nearSegment(P, a, d) < near);
    if (on) return { it, h: -1 };
  }
  return null;
}
const saveUndo = (c) => { undo.push({ c, items: JSON.stringify(c.items), scale: c.scale }); if (undo.length > 60) undo.shift(); $('#undo').disabled = false; };
function undoOne() {
  if (draft) { draft = null; say(); dirty = true; return; }
  const s = undo.pop(); if (!s) return;
  s.c.items = JSON.parse(s.items); s.c.scale = s.scale; sel = null; keep(s.c); refresh();
}

const fingers = new Map();
let drag = null, pinch = null;
view.addEventListener('pointerdown', (e) => {
  if (e.button || !clips.length) return;
  view.setPointerCapture(e.pointerId);
  const P = scr(e); fingers.set(e.pointerId, P);
  if (fingers.size === 2) { // two fingers zoom, whatever the tool
    if (drag?.undo) undo.pop();
    draft = null; drag = null; const [a, b] = [...fingers.values()], p = paneAt(a);
    pinch = { p, d: dist(a, b), z: p.c.pan.z, at: back(p, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]) }; dirty = true; return;
  }
  if (fingers.size > 2) return;
  const p = paneAt(P); if (clips[active] !== p.c && !draft) pick(clips.indexOf(p.c));
  stop();
  const touch = e.pointerType === 'touch', at = back(p, P);
  if (draft) { if (draft.c !== p.c) return; draft.it.pts[draft.it.pts.length - 1] = at; drag = { p: P, moved: true }; dirty = true; return; }
  const h = tool === 'move' && hit(p, P, touch);
  if (h) {
    saveUndo(p.c); sel = { c: p.c, it: h.it }; drag = { p: P, from: at, it: h.it, h: h.h, pts: h.it.pts.map((x) => [...x]), undo: true }; refreshPanel(); dirty = true; return;
  }
  sel = null;
  if (tool === 'move') { drag = { p: P, pan: { ...p.c.pan }, pane: p }; refreshPanel(); dirty = true; return; }
  const it = { type: tool, pts: [at], colour, t: p.c.times[p.c.seen], stay: false };
  if (tool === 'text') { askText(p.c, it); return; }
  if (tool !== 'free') it.pts.push([...at]);
  draft = { c: p.c, it }; drag = { p: P, moved: false }; say(); dirty = true;
});
view.addEventListener('pointermove', (e) => {
  if (!clips.length) return;
  const P = scr(e), here = paneAt(P);
  pointer = { c: here.c, at: back(here, P) };
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, P);
  if (pinch && fingers.size >= 2) {
    const [a, b] = [...fingers.values()]; zoomTo(pinch.p, pinch.z * dist(a, b) / Math.max(1, pinch.d), pinch.at, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); return;
  }
  if (draft) {
    const p = layoutNow().find((x) => x.c === draft.c), at = back(p, P);
    if (draft.it.type === 'free') { if (drag && dist(P, drag.p) > 2 * unit()) { draft.it.pts.push(at); drag.p = P; } } else {
      draft.it.pts[draft.it.pts.length - 1] = at; if (drag && dist(P, drag.p) > 6 * unit()) drag.moved = true;
    }
    dirty = true; return;
  }
  if (!drag) { if (e.pointerType !== 'touch') view.style.cursor = tool !== 'move' ? 'crosshair' : hit(here, P) ? 'pointer' : here.c.pan.z > 1 ? 'grab' : 'default'; return; }
  if (drag.it) {
    const p = layoutNow().find((x) => x.c === sel.c), at = back(p, P), d = [at[0] - drag.from[0], at[1] - drag.from[1]];
    if (!drag.moved && dist(P, drag.p) < 4 * unit()) return;
    drag.moved = true;
    drag.it.pts = drag.pts.map((x, i) => (drag.h < 0 || drag.h === i || (drag.it.type === 'circle' && drag.h === 0) ? [x[0] + d[0], x[1] + d[1]] : x)); dirty = true;
  } else if (drag.pan) {
    const { c, s } = drag.pane; c.pan.x = drag.pan.x + (P[0] - drag.p[0]) / s; c.pan.y = drag.pan.y + (P[1] - drag.p[1]) / s; tame(c); dirty = true;
  }
});
const lift = (e) => {
  fingers.delete(e.pointerId);
  if (pinch) { if (!fingers.size) pinch = null; return; }
  if (draft && drag) {
    const { it, c } = draft;
    if (it.type === 'free') { if (it.pts.length > 2) finish(c, it); else draft = null; }
    else if (drag.moved) { if (it.pts.length < POINTS[it.type]) it.pts.push([...it.pts.at(-1)]); else finish(c, it); }
    drag = null; say(); dirty = true; return;
  }
  if (drag?.it) { if (drag.moved) { keep(sel.c); refresh(); } else undo.pop(); $('#undo').disabled = !undo.length; }
  drag = null;
};
view.addEventListener('pointerup', lift);
view.addEventListener('pointercancel', (e) => { fingers.delete(e.pointerId); if (!fingers.size) pinch = null; if (draft) draft = null; drag = null; say(); dirty = true; });
view.addEventListener('pointerleave', () => { if (!drag) pointer = null; });

function finish(c, it) {
  if (it.type !== 'free' && it.pts.some((x, i) => i && dist(x, it.pts[0]) < 2)) { draft = null; return; }
  saveUndo(c); c.items.push(it); draft = null; if (it.type !== 'free') setTool('move');
  sel = { c, it };
  keep(c); refresh();
  if (it.type === 'ruler' && !c.scale) askScale(c, it);
}
const tame = (c) => { const lim = (n) => n / 2 * Math.max(0, 1 - 1 / c.pan.z) + n * 0.1 * (c.pan.z > 1); c.pan.x = Math.max(-lim(c.w), Math.min(lim(c.w), c.pan.x)); c.pan.y = Math.max(-lim(c.h), Math.min(lim(c.h), c.pan.y)); };
function zoomTo(p, z, at, P) {
  const { c } = p; c.pan.z = Math.max(1, Math.min(12, z)); p.s = Math.min(p.w / c.w, p.h / c.h) * c.pan.z;
  const x = c.flip ? c.w - at[0] : at[0];
  c.pan.x = (P[0] - p.x - p.w / 2) / p.s - x + c.w / 2; c.pan.y = (P[1] - p.y - p.h / 2) / p.s - at[1] + c.h / 2;
  tame(c); dirty = true;
}
view.addEventListener('wheel', (e) => { if (!clips.length) return; e.preventDefault(); const P = scr(e), p = paneAt(P); zoomTo(p, p.c.pan.z * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), back(p, P), P); }, { passive: false });
view.addEventListener('dblclick', (e) => { if (tool !== 'move' || !clips.length) return; Object.assign(paneAt(scr(e)).c.pan, { z: 1, x: 0, y: 0 }); dirty = true; });

function askText(c, it) {
  const d = $('#d-text'), box = $('#text-in'); box.value = ''; d.returnValue = ''; d.showModal(); box.focus();
  d.onclose = () => { const text = box.value.trim(); if (d.returnValue === 'ok' && text) { it.text = text; finish(c, it); } };
}
function askScale(c, it) {
  const d = $('#d-scale'), box = $('#scale-in'); box.value = ''; $('#scale-err').textContent = ''; d.returnValue = ''; d.showModal(); box.focus();
  d.querySelector('form').onsubmit = (e) => { const n = Number(box.value.replace(',', '.')); if (!(n > 0 && n < 1e6)) { e.preventDefault(); $('#scale-err').textContent = 'Enter a number above zero, such as 45.'; box.focus(); } };
  d.onclose = () => { if (d.returnValue !== 'ok') return; saveUndo(c); c.scale = { per: Number(box.value.replace(',', '.')) / dist(it.pts[0], it.pts[1]), unit: $('#scale-unit').value }; keep(c); refresh(); };
}
function removeItem(c, it) { saveUndo(c); c.items = c.items.filter((x) => x !== it); if (sel?.it === it) sel = null; keep(c); refresh(); }

/* ---------- controls ---------- */

function setTool(t) { tool = t; draft = null; sel = null; for (const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed', b.dataset.tool === t); view.style.cursor = t === 'move' ? 'default' : 'crosshair'; say(); dirty = true; }
function say() {
  const h = HINTS[tool];
  $('#hint').textContent = !h || playing ? '' : h[Math.min(h.length - 1, draft ? draft.it.pts.length - 1 : 0)];
}
function lineUp() {
  if (!clips.length) return;
  stop();
  if (clips.length === 2 && linked) { linked = false; part = null; now = toClock(clips[active], clips[active].times[clips[active].i]); toast('Each video now moves on its own.'); } else {
    for (const c of clips) { c.mark = c.times[c.i]; keep(c); }
    linked = true; part = null; now = 0;
    if (clips.length === 2) toast('Lined up. Both videos now move together.');
  }
  refresh();
}
const text = (tag, t, cls) => { const e = document.createElement(tag); if (t) e.textContent = t; if (cls) e.className = cls; return e; };
const icon = (n) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + n); s.append(u); return s; };
const nice = (n) => String(Math.round(n * 100) / 100);
const describe = (c, it) => (it.type === 'angle' ? `Angle ${Math.round(angle(...it.pts))}°` : it.type === 'ruler' ? (c.scale ? `Length ${length(dist(it.pts[0], it.pts[1]), c.scale)}` : 'Length, not set') : it.type === 'text' ? it.text : NAMES[it.type]);

function refreshPanel() {
  const panel = $('#panel'), top = panel.scrollTop, shut = text('button', '', 'shut');
  shut.append(icon('x')); shut.setAttribute('aria-label', 'Close'); shut.onclick = () => { panel.classList.remove('on'); $('#more').focus(); };
  panel.replaceChildren(shut, ...clips.map((c, n) => {
    const s = document.createElement('section'); s.append(text('h2', c.name));
    const row = text('div', '', 'set'), lab = text('label', 'Filmed at '), inp = document.createElement('input');
    inp.type = 'text'; inp.inputMode = 'decimal'; inp.value = nice(c.filmed); inp.setAttribute('aria-label', `Frames a second ${c.name} was filmed at`);
    inp.onchange = () => { const v = Number(inp.value); if (!(v >= 1 && v <= 20000)) { inp.value = nice(c.filmed); toast('Enter the frames a second it was filmed at, such as 240.'); return; } stop(); if (!c.exact && v !== c.rate) { c.rate = v; c.times = evenTimes(c.duration, v); } c.filmed = Math.abs(v - c.rate) < 0.01 ? c.rate : v; c.slow = c.filmed / c.rate; part = null; keep(c); go(toClock(c, c.times[Math.min(c.i, c.times.length - 1)])); refresh(); };
    lab.append(inp); row.append(lab, text('span', 'frames/s')); s.append(row);
    if (!c.exact) s.append(text('p', 'This file does not list its frames, so steps are a guess at this rate.', 'muted'));
    else if (c.slow > 1.01) s.append(text('p', `Slow-motion file: the clock runs ${nice(c.slow)} times slower than the video to show real time.`, 'muted'));
    const acts = text('div', '', 'set');
    const flip = text('button', c.flip ? 'Unflip' : 'Flip left and right', 'link'); flip.onclick = () => { c.flip = !c.flip; keep(c); refresh(); };
    const rem = text('button', 'Remove video', 'link'); rem.setAttribute('aria-label', `Remove ${c.name}`); rem.onclick = () => removeClip(n);
    acts.append(flip, rem);
    if (clips.length === 1) { const twice = text('button', 'Compare with another part of this video', 'link'); twice.onclick = () => open([c.file]); acts.append(twice); }
    if (c.scale) { const un = text('button', 'Clear the length scale', 'link'); un.onclick = () => { saveUndo(c); c.scale = null; keep(c); refresh(); }; acts.append(un); }
    s.append(acts);
    if (!c.items.length) s.append(text('p', 'No drawings yet. Choose a tool and draw on the picture. Each drawing belongs to the frame you made it on.', 'muted'));
    else {
      const ul = text('ul', '', 'marks');
      for (const it of [...c.items].sort((a, b) => a.t - b.t)) {
        const li = document.createElement('li'), b = text('button', '', 'go-to'), name = describe(c, it), when = clock(toClock(c, it.t));
        b.append(text('b', name), text('small', it.stay ? 'Always shown' : when));
        b.onclick = () => { stop(); if (clips[active] !== c) pick(n); go(toClock(c, it.t)); sel = { c, it }; if (it.type === 'ruler' && !c.scale) askScale(c, it); $('#panel').classList.remove('on'); dirty = true; };
        const stay = text('button', 'Always', 'stay'); stay.setAttribute('aria-pressed', it.stay); stay.setAttribute('aria-label', `Always show ${name}`); stay.onclick = () => { saveUndo(c); const cur = c.items.find((x) => x === it); cur.stay = !cur.stay; if (!cur.stay) cur.t = it.t; keep(c); refresh(); };
        const bin = text('button', '', 'bin'); bin.append(icon('bin')); bin.setAttribute('aria-label', `Delete ${name}`); bin.onclick = () => removeItem(c, it);
        li.append(b, stay, bin); ul.append(li);
      }
      s.append(ul);
    }
    return s;
  }));
  panel.scrollTop = top;
}
function refreshPlay() { $('#play').replaceChildren(icon(playing ? 'pause' : 'play')); $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Play'); }
function refresh() {
  if (!clips.length) return;
  const two = clips.length === 2;
  $('#add').hidden = two; $('#layout').hidden = !two;
  $('#mark').textContent = !two ? 'Set the clock to zero here' : linked ? 'Move them separately' : 'Line them up here';
  for (const b of document.querySelectorAll('[data-layout]')) b.setAttribute('aria-pressed', b.dataset.layout === layout);
  $('#fade-l').hidden = layout !== 'over';
  $('#undo').disabled = !undo.length; $('#whole').hidden = !part; $('#repeat').setAttribute('aria-pressed', repeat);
  $('#from').setAttribute('aria-pressed', !!part); $('#to').setAttribute('aria-pressed', !!part);
  const n = clips.reduce((s, c) => s + c.items.length, 0); $('#more').textContent = n ? `Drawings (${n})` : 'Drawings';
  for (const b of $('#speed').children) b.setAttribute('aria-pressed', Number(b.value) === speed);
  refreshPanel(); refreshPlay(); paintTrack(); say(); dirty = true;
}

/* ---------- the track ---------- */

let frame = [0, 1];
const pc = (at) => `${(at - frame[0]) / (frame[1] - frame[0]) * 100}%`;
const spot = (cls, left) => { const d = text('div', '', cls); d.style.left = left; return d; };
function paintTrack() {
  if (!clips.length) return;
  frame = span(clips);
  const lanes = clips.map((c, n) => {
    const lane = text('div', '', 'lane' + (n === active ? ' on' : '')), bar = text('div', '', 'bar'); lane.dataset.n = n;
    bar.style.left = pc(toClock(c, 0)); bar.style.width = `${c.duration / c.slow / (frame[1] - frame[0]) * 100}%`;
    bar.append(text('span', c.name)); lane.append(bar);
    for (const it of c.items) if (!it.stay) { const t = spot('tick', pc(toClock(c, it.t))); t.style.setProperty('--c', it.colour); lane.append(t); }
    if (!linked) { const h = spot('head', pc(toClock(c, c.times[c.i]))); h.dataset.n = n; lane.append(h); }
    return lane;
  });
  const extra = [];
  if (part) {
    const a = spot('off', '0'); a.style.width = pc(part[0]); const b = spot('off', pc(part[1])); b.style.right = '0'; extra.push(a, b);
    part.forEach((v, k) => { const g = spot('grip', pc(v)); g.dataset.k = k; extra.push(g); });
  }
  if (linked && (clips.length === 2 || clips[0].mark > 0)) extra.push(spot('zero', pc(0)));
  if (linked) extra.push(spot('head', pc(now)));
  $('#track').replaceChildren(...lanes, ...extra); paintHead();
}
function paintHead() {
  const c = clips[active], T = $('#track');
  const h = linked ? T.querySelector(':scope > .head') : T.querySelector(`.lane .head[data-n="${active}"]`);
  if (h) h.style.left = pc(now);
  const words = `${clock(now)}`; const o = $('#clock');
  const f = `Frame ${c.i + 1} of ${c.times.length}`;
  if (o.dataset.v !== words + f) { o.dataset.v = words + f; o.replaceChildren(words, text('small', f)); T.setAttribute('aria-valuenow', Math.round((now - frame[0]) / (frame[1] - frame[0]) * 1000)); T.setAttribute('aria-valuetext', `${words}, ${f}`); }
}
let scrub = null;
$('#track').addEventListener('pointerdown', (e) => {
  if (e.button) return;
  const grip = e.target.closest('.grip'), lane = e.target.closest('.lane');
  stop();
  if (grip) scrub = { k: Number(grip.dataset.k) }; else { if (lane && Number(lane.dataset.n) !== active) pick(Number(lane.dataset.n)); scrub = {}; }
  $('#track').setPointerCapture(e.pointerId); scrubTo(e);
});
function scrubTo(e) {
  const r = $('#track').getBoundingClientRect(), at = frame[0] + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (frame[1] - frame[0]);
  if (scrub.k !== undefined) { part[scrub.k] = scrub.k ? Math.max(part[0] + 0.05, at) : Math.min(part[1] - 0.05, at); }
  const c = clips[active], k = place(c, at), t = toClock(c, c.times[k]);
  go(at >= toClock(c, 0) && at <= toClock(c, c.duration) ? t : at);
}
$('#track').addEventListener('pointermove', (e) => { if (scrub) scrubTo(e); });
for (const n of ['pointerup', 'pointercancel']) $('#track').addEventListener(n, () => { scrub = null; });
function setPart(k) {
  if (!clips.length) return; stop();
  const [a, b] = span(scope()), p = part ? [...part] : [a, b];
  p[k] = now;
  if (p[1] - p[0] < 0.05) { toast(k ? 'The end has to come after the start.' : 'The start has to come before the end.'); return; }
  part = p; refresh();
}

/* ---------- saving ---------- */

const size = (long) => { // the shape that fits the videos with no empty bars
  const r = clips.map((c) => c.w / c.h);
  let shape = r[0];
  if (clips.length === 2) { if (layout === 'over') shape = Math.max(...r); else { const row = r[0] + r[1], col = 1 / (1 / r[0] + 1 / r[1]), st = view.width / view.height; shape = Math.abs(Math.log(row / st)) < Math.abs(Math.log(col / st)) ? row : col; } }
  const W = shape >= 1 ? long : long * shape; return [Math.round(W / 2) * 2, Math.round(W / shape / 2) * 2];
};
function save(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
const fileName = (ext) => `${clips.map((c) => c.name).join(' and ').replace(/[\\/:*?"<>|]/g, '').slice(0, 80)} - Nazar.${ext}`;
function snap() {
  stop(); view.focus();
  const cv = document.createElement('canvas'); [cv.width, cv.height] = size(1920);
  const ptr = pointer; pointer = null; paint(cv.getContext('2d'), cv.width, cv.height, Math.max(cv.width, cv.height) / 1000, false); pointer = ptr;
  cv.toBlob((b) => (b ? (save(b, fileName('png')), toast('Picture saved to your downloads.')) : toast('The picture could not be saved.')), 'image/png');
}
async function record() {
  if (recorder) { recorder.stop(); return; }
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('This browser can’t record. Try a newer Chrome, Edge or Safari.'); return; }
  const d = $('#d-rec'); d.returnValue = ''; d.showModal();
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    const B = $('#rec'); B.disabled = true; B.textContent = 'Starting…'; let voice = null;
    if ($('#mic').checked) try { voice = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('No microphone access, so this is recording without your voice.', 7000); }
    const cv = document.createElement('canvas'); [cv.width, cv.height] = size(1280); const g = cv.getContext('2d'), u = Math.max(cv.width, cv.height) / 1000;
    paint(g, cv.width, cv.height, u, false);
    const stream = cv.captureStream(30); if (voice) for (const t of voice.getAudioTracks()) stream.addTrack(t);
    const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6e6 }), parts = [], from = Date.now();
    const clear = setInterval(() => { const s = Math.floor((Date.now() - from) / 1000); B.textContent = `Stop ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 250);
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    rec.onstop = () => {
      clearInterval(clear); recorder = null; B.classList.remove('on'); B.textContent = 'Record review'; view.focus(); stream.getTracks().forEach((t) => t.stop());
      const kind = (rec.mimeType || type).split(';')[0], b = new Blob(parts, { type: kind });
      if (b.size) { save(b, fileName(kind.includes('mp4') ? 'mp4' : 'webm')); toast('Review saved to your downloads.'); } else toast('Nothing was recorded.');
    };
    rec.onerror = () => { toast('Recording stopped because of an error.'); if (rec.state !== 'inactive') rec.stop(); };
    recorder = { frame: () => clips.length && paint(g, cv.width, cv.height, u, false), stop: () => rec.state !== 'inactive' && rec.stop() };
    rec.start(1000); B.disabled = false; B.classList.add('on'); view.focus(); B.textContent = 'Stop 0:00';
  };
}

/* ---------- wiring ---------- */

for (const [name, c] of COLOURS) { const b = document.createElement('button'); b.style.setProperty('--c', c); b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', c === colour); b.onclick = () => { colour = c; for (const x of $('#colours').children) x.setAttribute('aria-pressed', x === b); if (sel) { saveUndo(sel.c); sel.it.colour = c; keep(sel.c); refresh(); } }; $('#colours').append(b); }
for (const s of SPEEDS) { const b = text('button', s === 1 ? '1×' : `${s}×`); b.value = s; b.onclick = () => { speed = s; refresh(); }; $('#speed').append(b); }
for (const b of document.querySelectorAll('[data-tool]')) b.onclick = () => { stop(); setTool(b.dataset.tool); };
for (const b of document.querySelectorAll('[data-layout]')) b.onclick = () => { layout = b.dataset.layout; refresh(); };
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close('');
$('#open').onclick = $('#add').onclick = () => $('#file').click();
$('#file').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) open(f); };
$('#demo').onclick = example;
$('#play').onclick = () => (playing ? stop() : play());
$('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1);
$('#mark').onclick = lineUp; $('#undo').onclick = undoOne; $('#snap').onclick = snap; $('#rec').onclick = record;
$('#repeat').onclick = () => { repeat = !repeat; refresh(); };
$('#from').onclick = () => setPart(0); $('#to').onclick = () => setPart(1); $('#whole').onclick = () => { part = null; refresh(); };
$('#fade').oninput = (e) => { fade = e.target.value / 100; dirty = true; };
$('#more').onclick = () => { $('#panel').classList.add('on'); $('#panel .shut').focus(); };
$('#keys').onclick = () => $('#d-keys').showModal();
const KEYS = { v: 'move', a: 'angle', l: 'line', r: 'arrow', e: 'circle', d: 'free', m: 'ruler', t: 'text' };
addEventListener('keydown', (e) => {
  if (!clips.length || document.querySelector('dialog[open]') || e.target.matches('input, select')) return;
  const k = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); undoOne(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k === ' ') { if (e.target.matches('button') && e.target.id !== 'play') return; e.preventDefault(); if (!e.repeat) playing ? stop() : play(); }
  else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); step((k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); }
  else if (k === 'home') { e.preventDefault(); stop(); go(-Infinity); } else if (k === 'end') { e.preventDefault(); stop(); go(Infinity); }
  else if (k === 'escape') { if (draft) draft = null; else if (tool !== 'move') setTool('move'); else sel = null; $('#panel').classList.remove('on'); say(); dirty = true; }
  else if ((k === 'delete' || k === 'backspace') && sel) { e.preventDefault(); removeItem(sel.c, sel.it); }
  else if (k === 'z') lineUp(); else if (k === 'i') setPart(0); else if (k === 'o') setPart(1);
  else if (k === 'c' && clips.length === 2) pick(1 - active);
  else if (KEYS[k]) { stop(); setTool(KEYS[k]); }
});
// After a mouse click on a control, the space bar should play, not press that control again.
$('#work').addEventListener('click', (e) => { if (e.detail && e.target.closest('#deck button, #tools button') && !document.querySelector('dialog[open]') && !$('#panel').classList.contains('on')) view.focus({ preventScroll: true }); });
$('#play').addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });
let over = 0;
addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { over++; document.body.classList.add('drop'); } });
addEventListener('dragleave', () => { if (over && !--over) document.body.classList.remove('drop'); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); over = 0; document.body.classList.remove('drop'); if (e.dataTransfer.files.length) open(e.dataTransfer.files); });
addEventListener('beforeunload', (e) => { if (recorder) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && !recorder) stop(); });
document.fonts?.ready.then(() => { dirty = true; });
setTool('move'); requestAnimationFrame(tick);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
