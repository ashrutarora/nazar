import test from 'node:test';
import assert from 'node:assert/strict';
import { openAsBlob } from 'node:fs';
import { frameTimes } from '../js/mp4.js';
import { frameAt, seekPoint, evenTimes, rateOf, toClock, toFile, span, angle, nearSegment, clock, length } from '../js/core.js';

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const at = (f) => openAsBlob(new URL('fixtures/' + f, import.meta.url));

test('reads every frame time of a 29.97 frames a second MP4', async () => {
  const t = await frameTimes(await at('ntsc.mp4'));
  assert.equal(t.length, 90); t.forEach((x, i) => near(x, i * 1001 / 30000, 1e-4)); near(rateOf(t), 29.97, 0.01);
});
test('reads a 240 frames a second MOV', async () => {
  const t = await frameTimes(await at('slow240.mov'));
  assert.equal(t.length, 240); t.forEach((x, i) => near(x, i / 240, 1e-4));
});
test('reads uneven frame times', async () => {
  const t = await frameTimes(await at('uneven.mp4')); let x = 0;
  assert.equal(t.length, 100);
  for (let i = 0; i < 100; i++) { near(t[i], x / 600, 1e-4); x += i % 7 === 0 ? 40 : i % 3 === 0 ? 10 : 20; }
});
test('gives up quietly on files that are not MP4 or are cut short', async () => {
  assert.equal(await frameTimes(new Blob(['not a video at all, sorry'])), null);
  assert.equal(await frameTimes(new Blob([])), null);
  const good = new Uint8Array(await (await at('ntsc.mp4')).arrayBuffer());
  for (let n = 1; n < good.length; n += 97) await frameTimes(new Blob([good.slice(0, n)]));
  for (let k = 0; k < 400; k++) { const bad = good.slice(); for (let j = 0; j < 8; j++) bad[(k * 7919 + j * 104729) % bad.length] = (k * 31 + j * 57) & 255; await frameTimes(new Blob([bad])); }
});
test('seeking to any frame lands inside that frame', () => {
  for (const t of [evenTimes(3, 30), [0, 0.03, 0.04, 0.2, 0.21]]) t.forEach((_, i) => assert.equal(frameAt(t, seekPoint(t, i, 3)), i));
  assert.equal(frameAt([0, 1, 2], -5), 0); assert.equal(frameAt([0, 1, 2], 99), 2);
});
test('two videos lined up share a clock, and slow motion shows real time', () => {
  const a = { mark: 1, slow: 1, duration: 3 }, b = { mark: 4, slow: 8, duration: 16 };
  assert.equal(toClock(a, 1), 0); assert.equal(toClock(b, 4), 0);
  assert.equal(toClock(b, 12), 1); assert.equal(toFile(b, 1), 12); assert.equal(toFile(a, 1), 2);
  assert.deepEqual(span([a, b]), [-1, 2]);
});
test('angles', () => {
  near(angle([0, 0], [1, 0], [0, 1]), 90); near(angle([0, 0], [1, 0], [-1, 0]), 180); near(angle([5, 5], [6, 5], [6, 6]), 45);
  for (let d = 1; d < 180; d++) near(angle([3, 4], [3 + 50, 4], [3 + 20 * Math.cos(-d * Math.PI / 180), 4 + 20 * Math.sin(-d * Math.PI / 180)]), d, 1e-6);
});
test('small helpers', () => {
  near(nearSegment([5, 3], [0, 0], [10, 0]), 3); near(nearSegment([13, 4], [0, 0], [10, 0]), 5);
  assert.equal(clock(0), '0.000 s'); assert.equal(clock(-0.00001), '0.000 s'); assert.equal(clock(0.2334), '+0.233 s'); assert.equal(clock(-1.5), '−1.500 s'); assert.equal(clock(75.25), '+1:15.250'); assert.equal(clock(59.9999), '+1:00.000');
  assert.equal(length(100, { per: 0.45, unit: 'cm' }), '45.0 cm'); assert.equal(length(100, null), '');
});
