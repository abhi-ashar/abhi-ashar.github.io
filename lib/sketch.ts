// Turns a picture of the room's outlines into pencil strokes: which line to draw, in what order, and when
// the pencil reaches every part of the paper. Done once, while the name is being written, from whatever the
// visitor's own screen is about to show, so it fits every window size.

export type Sketch = {
  /** When each spot is reached, 0..1 as bytes, bottom row first (ready to be a texture). */
  times: Uint8Array;
  width: number;
  height: number;
  /** The pencil's journey: x, y (0..1 from the top left), time (0..1), and 1 if it is drawing. */
  path: Float32Array;
};

let current: Sketch | null = null;
let ready = () => {};
export const whenSketched = new Promise<void>((resolve) => (ready = resolve));
export const getSketch = () => current;
export function setSketch(s: Sketch) {
  current = s;
  ready();
}

/** Set for the single frame in which the scene shows only its outlines, hidden behind the paper. */
export const tracing = { on: false };

/** Longest side of the picture that gets traced. */
export const TRACE_SIZE = 640;
/** The pencil draws the longest lines, up to this many picture widths; smaller detail fills in behind it. */
const TRAVEL = 11;
const LIFTED_SPEED = 3.5;

const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];

/** Zhang-Suen thinning: wears every line down to one pixel wide. */
function thin(on: Uint8Array, w: number, h: number) {
  let live: number[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (on[y * w + x]) live.push(y * w + x);
  for (let round = 0; round < 12; round++) {
    let changed = false;
    for (let half = 0; half < 2; half++) {
      const drop: number[] = [];
      for (const i of live) {
        const n = on[i - w], ne = on[i - w + 1], e = on[i + 1], se = on[i + w + 1];
        const s = on[i + w], sw = on[i + w - 1], we = on[i - 1], nw = on[i - w - 1];
        const count = n + ne + e + se + s + sw + we + nw;
        if (count < 2 || count > 6) continue;
        const turns = +(!n && !!ne) + +(!ne && !!e) + +(!e && !!se) + +(!se && !!s) + +(!s && !!sw) + +(!sw && !!we) + +(!we && !!nw) + +(!nw && !!n);
        if (turns !== 1) continue;
        if (half ? n * e * we || n * s * we : n * e * s || e * s * we) continue;
        drop.push(i);
      }
      for (const i of drop) on[i] = 0;
      if (drop.length) {
        changed = true;
        live = live.filter((i) => on[i]);
      }
    }
    if (!changed) break;
  }
  return live;
}

/** Follows the thinned lines, carrying straight on through crossings the way a hand would. */
function follow(on: Uint8Array, live: number[], w: number) {
  const left = on.slice();
  const strokes: number[][] = [];
  const walk = (start: number) => {
    const line = [start];
    left[start] = 0;
    let at = start;
    for (;;) {
      // heading, judged over the last few steps
      const back = line[Math.max(0, line.length - 7)];
      const hx = (at % w) - (back % w), hy = ((at / w) | 0) - ((back / w) | 0);
      const hl = Math.hypot(hx, hy) || 1;
      let best = -1, score = line.length > 4 ? -0.35 : -2; // a sharp corner ends the stroke
      for (let d = 0; d < 8; d++) {
        const j = at + DY[d] * w + DX[d];
        if (!left[j]) continue;
        const v = (hx * DX[d] + hy * DY[d]) / (hl * Math.hypot(DX[d], DY[d]));
        if (v > score) {
          score = v;
          best = j;
        }
      }
      if (best < 0) return line;
      left[best] = 0;
      line.push(best);
      at = best;
    }
  };
  const ends = live.filter((i) => DX.reduce((n, dx, d) => n + on[i + DY[d] * w + dx], 0) === 1);
  for (const i of [...ends, ...live]) {
    if (!left[i]) continue;
    const forward = walk(i);
    const backward = walk(i); // `i` may have been the middle of a line
    strokes.push(backward.length > 1 ? [...backward.reverse(), ...forward.slice(1)] : forward);
  }
  return strokes;
}

export function traceSketch(pixels: Uint8ClampedArray, w: number, h: number): Sketch | null {
  const on = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) on[y * w + x] = pixels[(y * w + x) * 4] > 100 ? 1 : 0;
  const live = thin(on, w, h);
  const strokes = follow(on, live, w)
    .filter((s) => s.length > 7)
    .sort((a, b) => b.length - a.length);

  // The lines worth drawing by hand.
  const main: number[][] = [];
  let ink = 0;
  for (const s of strokes) {
    if (ink > TRAVEL * w || s.length < 14) break;
    main.push(s);
    ink += s.length;
  }
  if (main.length < 5) return null;

  // Start with the person at the desk and work outwards, always picking up the nearest line next.
  const X = (i: number) => i % w;
  const Y = (i: number) => (i / w) | 0;
  const cx = w * 0.36, cy = h * 0.52;
  let px = cx, py = cy, length = 0;
  const legs: { points: number[]; from: number; lift: number }[] = [];
  while (main.length) {
    let pick = 0, flip = false, low = Infinity;
    main.forEach((s, k) => {
      for (const end of [0, 1]) {
        const i = end ? s[s.length - 1] : s[0];
        const cost = Math.hypot(X(i) - px, Y(i) - py) + 0.55 * Math.hypot(X(i) - cx, Y(i) - cy);
        if (cost < low) {
          low = cost;
          pick = k;
          flip = !!end;
        }
      }
    });
    const points = main.splice(pick, 1)[0];
    if (flip) points.reverse();
    const lift = legs.length ? Math.hypot(X(points[0]) - px, Y(points[0]) - py) / LIFTED_SPEED : 0;
    legs.push({ points, from: length + lift, lift });
    length += lift + points.length;
    px = X(points[points.length - 1]);
    py = Y(points[points.length - 1]);
  }

  // When the pencil passes each spot; everything else waits for the nearest line, then fills in behind it.
  const when = new Float32Array(w * h).fill(1);
  const away = new Float32Array(w * h).fill(1e6);
  const path: number[] = [];
  for (const { points, from } of legs) {
    points.forEach((i, k) => {
      const t = (from + k) / length;
      when[i] = t;
      away[i] = 0;
      if (k % 4 === 0 || k === points.length - 1) path.push((X(i) + 0.5) / w, (Y(i) + 0.5) / h, t, k ? 1 : 0);
    });
  }
  const spread = (i: number, j: number, d: number) => {
    if (away[j] + d >= away[i]) return;
    away[i] = away[j] + d;
    when[i] = when[j];
  };
  for (let y = 1; y < h; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      spread(i, i - 1, 1);
      spread(i, i - w, 1);
      spread(i, i - w - 1, 1.414);
      spread(i, i - w + 1, 1.414);
    }
  for (let y = h - 2; y >= 0; y--)
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      spread(i, i + 1, 1);
      spread(i, i + w, 1);
      spread(i, i + w + 1, 1.414);
      spread(i, i + w - 1, 1.414);
    }

  const times = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + Math.min(w - 2, Math.max(1, x));
      const late = away[i] < 2.5 ? 0 : Math.min(0.14, (away[i] / w) * 1.6);
      times[(h - 1 - y) * w + x] = Math.min(240, Math.round((when[i] + late) * 240));
    }
  return { times, width: w, height: h, path: new Float32Array(path) };
}

/** Where the pencil is at a moment of the drawing, and how it is moving. */
export function pencilAt(path: Float32Array, t: number) {
  let lo = 0, hi = path.length / 4 - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid * 4 + 2] <= t) lo = mid;
    else hi = mid;
  }
  const a = lo * 4, b = hi * 4;
  const f = Math.min(1, Math.max(0, (t - path[a + 2]) / Math.max(1e-6, path[b + 2] - path[a + 2])));
  return { x: path[a] + (path[b] - path[a]) * f, y: path[a + 1] + (path[b + 1] - path[a + 1]) * f, down: path[b + 3] === 1 };
}
