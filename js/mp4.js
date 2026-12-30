// Reads the exact time of every picture out of an MP4 or MOV file.
// Browsers can only seek by seconds, so stepping one frame needs this table.
// Only the index is read, never the whole video.

const name = (v, p) => String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3));

function* boxes(v, from, to) {
  let p = from;
  while (p + 8 <= to) {
    let size = v.getUint32(p), head = 8;
    if (size === 1 && p + 16 <= to) { size = Number(v.getBigUint64(p + 8)); head = 16; }
    if (size === 0) size = to - p;
    if (size < head) return;
    yield { type: name(v, p + 4), from: p + head, to: Math.min(p + size, to) };
    p += size;
  }
}

const find = (v, box, ...path) => {
  for (const type of path) {
    let hit = null;
    for (const b of boxes(v, box.from, box.to)) if (b.type === type) { hit = b; break; }
    if (!hit) return null;
    box = hit;
  }
  return box;
};

async function index(file) {
  let p = 0;
  while (p + 8 <= file.size) {
    const h = new DataView(await file.slice(p, p + 16).arrayBuffer());
    let size = h.getUint32(0);
    if (size === 1 && h.byteLength >= 16) size = Number(h.getBigUint64(8));
    if (size === 0) size = file.size - p;
    if (size < 8) return null;
    if (name(h, 4) === 'moov') return size > 2e8 ? null : new DataView(await file.slice(p, p + size).arrayBuffer());
    p += size;
  }
  return null;
}

/** Sorted times in seconds, or null when the file has no usable index. */
export async function frameTimes(file) {
  try {
    const v = await index(file);
    if (!v) return null;
    const moov = find(v, { from: 0, to: v.byteLength }, 'moov');
    const mvhd = find(v, moov, 'mvhd');
    const movieScale = v.getUint32(mvhd.from + (v.getUint8(mvhd.from) ? 20 : 12));
    for (const trak of boxes(v, moov.from, moov.to)) {
      if (trak.type !== 'trak') continue;
      const hdlr = find(v, trak, 'mdia', 'hdlr');
      if (!hdlr || name(v, hdlr.from + 8) !== 'vide') continue;
      const mdhd = find(v, trak, 'mdia', 'mdhd'), stbl = find(v, trak, 'mdia', 'minf', 'stbl');
      const scale = v.getUint32(mdhd.from + (v.getUint8(mdhd.from) ? 20 : 12));
      const times = [];
      const stts = find(v, stbl, 'stts');
      let t = 0;
      for (let i = 0, n = v.getUint32(stts.from + 4); i < n; i++) {
        const count = v.getUint32(stts.from + 8 + i * 8), step = v.getUint32(stts.from + 12 + i * 8);
        if (times.length + count > 5e6) return null;
        for (let k = 0; k < count; k++) { times.push(t); t += step; }
      }
      // Files store pictures in the order they are decoded. This puts them in the order they are shown.
      const ctts = find(v, stbl, 'ctts');
      if (ctts) {
        for (let i = 0, k = 0, n = v.getUint32(ctts.from + 4); i < n; i++) {
          const count = v.getUint32(ctts.from + 8 + i * 8), shift = v.getInt32(ctts.from + 12 + i * 8);
          for (let j = 0; j < count && k < times.length; j++) times[k++] += shift;
        }
      }
      // An edit list can trim the start of a clip or delay it.
      let start = 0, delay = 0, length = Infinity;
      const elst = find(v, trak, 'edts', 'elst');
      if (elst) {
        const wide = v.getUint8(elst.from) === 1, row = wide ? 20 : 12;
        for (let i = 0, n = v.getUint32(elst.from + 4); i < n; i++) {
          const p = elst.from + 8 + i * row;
          const span = wide ? Number(v.getBigUint64(p)) : v.getUint32(p);
          const media = wide ? Number(v.getBigInt64(p + 8)) : v.getInt32(p + 4);
          if (media === -1) { delay += span / movieScale; continue; }
          start = media; if (span) length = span / movieScale;
          break;
        }
      }
      const shown = times.map((x) => (x - start) / scale).filter((x) => x > -1e-6 && x < length - 1e-6).map((x) => Math.max(0, x) + delay).sort((a, b) => a - b);
      return shown.length > 1 ? shown : null;
    }
  } catch { /* A damaged or unusual file: the caller falls back to even steps. */ }
  return null;
}
