// The sums behind the screen: frames, lining two clips up, angles and lengths.

/** Which picture is on screen at time t. */
export function frameAt(times, t) {
  let lo = 0, hi = times.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (times[m] <= t + 1e-4) lo = m; else hi = m - 1; }
  return lo;
}

/** Aim for the middle of a picture's time on screen, so rounding never lands on its neighbour. */
export function seekPoint(times, i, duration) {
  const next = i + 1 < times.length ? times[i + 1] : Math.max(duration || 0, times[i] + (i ? times[i] - times[i - 1] : 0.02));
  return times[i] + (next - times[i]) / 2;
}

export function evenTimes(duration, fps) {
  const n = Math.max(1, Math.min(2e6, Math.round(duration * fps)));
  return Array.from({ length: n }, (_, i) => i / fps);
}

/** The usual frame rate: the middle gap, so one odd frame does not change it. */
export function rateOf(times) {
  if (times.length < 2) return 30;
  const gaps = [];
  const step = Math.max(1, Math.floor(times.length / 2000));
  for (let i = 1; i < times.length; i += step) gaps.push(times[i] - times[i - 1]);
  gaps.sort((a, b) => a - b);
  return 1 / (gaps[gaps.length >> 1] || 1 / 30);
}

// A clip has a `mark` (the moment its clock reads zero) and `slow`: how many seconds of file show one real second.
export const toClock = (c, t) => (t - c.mark) / c.slow;
export const toFile = (c, clock) => c.mark + clock * c.slow;

export function span(clips) {
  return [Math.min(...clips.map((c) => toClock(c, 0))), Math.max(...clips.map((c) => toClock(c, c.duration)))];
}

/** The angle at b, between the lines to a and c. */
export function angle(b, a, c) {
  const x1 = a[0] - b[0], y1 = a[1] - b[1], x2 = c[0] - b[0], y2 = c[1] - b[1];
  return Math.abs(Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2)) * 180 / Math.PI;
}

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function nearSegment(p, a, b) {
  const l = dist(a, b) ** 2;
  const u = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l)) : 0;
  return dist(p, [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]);
}

export function clock(s) {
  const n = Math.round(Math.abs(s) * 1000) / 1000, sign = n === 0 ? '' : s < 0 ? '−' : '+';
  const m = Math.floor(n / 60);
  return sign + (m ? `${m}:${(n - m * 60).toFixed(3).padStart(6, '0')}` : n.toFixed(3) + ' s');
}

export function length(px, scale) {
  if (!scale) return '';
  const v = px * scale.per;
  return `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ${scale.unit}`;
}
