// Turns a picture of the room's outlines into pencil strokes: which line to draw, in what order, and when
// the pencil reaches every part of the paper. Done once, from whatever the visitor's own screen is about to
// show, so it fits every window size.

export type Sketch = {
  /** When each spot is reached, as two bytes (high, low) per spot, top row first. */
  times: Uint8Array;
  width: number;
  height: number;
  /** The pencil's journey: x, y (0..1 from the top left), time (0..1), and 1 if it is drawing. */
  path: Float32Array;
  /** How long it should take at an unhurried pace. */
  seconds: number;
};

/** Longest side of the picture that gets traced. */
export const TRACE_SIZE = 900;
/** The pencil draws the longest lines, up to this many picture widths; what is left fills in behind it. */
const TRAVEL = 17;
/** Shortest line worth drawing by hand, in traced pixels. */
const SHORTEST = 11;
/** Picture widths per second. */
const PACE = 2.5;

const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];

/** Zhang-Suen thinning: wears every line down to one pixel wide. */
function* thin(on: Uint8Array, w: number, h: number): Generator<void, number[]> {
  let live: number[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (on[y * w + x]) live.push(y * w + x);
  yield;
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
      yield;
    }
    if (!changed) break;
  }
  return live;
}

/** Follows the thinned lines, carrying straight on through crossings the way a hand would. */
function* follow(on: Uint8Array, live: number[], w: number): Generator<void, number[][]> {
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
      let best = -1, score = line.length > 4 ? -0.35 : -2; // a very sharp corner ends the stroke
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
  yield;
  let since = 0;
  for (const i of [...ends, ...live]) {
    if (!left[i]) continue;
    const forward = walk(i);
    const backward = walk(i); // `i` may have been the middle of a line
    strokes.push(backward.length > 1 ? [...backward.reverse(), ...forward.slice(1)] : forward);
    if ((since += forward.length + backward.length) > 4000) {
      since = 0;
      yield;
    }
  }
  return strokes;
}

/**
 * Plans the drawing. A generator, so it can be spread over several frames without holding up the animation
 * that is playing meanwhile. Returns null if there is too little to draw.
 */
export function* traceSketch(pixels: Uint8ClampedArray, w: number, h: number): Generator<void, Sketch | null> {
  const on = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) on[y * w + x] = pixels[(y * w + x) * 4 + 2] > 100 ? 1 : 0;
  yield;
  const live = yield* thin(on, w, h);
  const strokes = (yield* follow(on, live, w)).filter((s) => s.length >= SHORTEST).sort((a, b) => b.length - a.length);

  const main: number[][] = [];
  let ink = 0;
  for (const s of strokes) {
    if (ink > TRAVEL * w) break;
    main.push(s);
    ink += s.length;
  }
  if (main.length < 5) return null;
  yield;

  // Start with the person at the desk and work outwards, always picking up a line close to the last one.
  const X = (i: number) => i % w;
  const Y = (i: number) => (i / w) | 0;
  const cx = w * 0.36, cy = h * 0.52;
  let px = cx, py = cy, total = 0;
  const legs: { points: number[]; from: number; takes: number }[] = [];
  while (main.length) {
    let pick = 0, flip = false, low = Infinity;
    for (let k = 0; k < main.length; k++) {
      const s = main[k];
      for (const end of [0, 1]) {
        const i = end ? s[s.length - 1] : s[0];
        const cost = Math.hypot(X(i) - px, Y(i) - py) + 0.22 * Math.hypot(X(i) - cx, Y(i) - cy);
        if (cost < low) {
          low = cost;
          pick = k;
          flip = !!end;
        }
      }
    }
    const points = main[pick];
    main[pick] = main[main.length - 1];
    main.pop();
    if (flip) points.reverse();
    // Long lines are swept faster than short ones, and a hop takes a moment however short it is.
    const hop = legs.length ? 5 + 2.2 * Math.hypot(X(points[0]) - px, Y(points[0]) - py) ** 0.62 : 0;
    const takes = 3.2 * points.length ** 0.78;
    legs.push({ points, from: total + hop, takes });
    total += hop + takes;
    px = X(points[points.length - 1]);
    py = Y(points[points.length - 1]);
    if (legs.length % 40 === 0) yield;
  }

  // When the pencil passes each spot; everything else waits for the nearest line, then fills in behind it.
  const when = new Float32Array(w * h).fill(1);
  const away = new Float32Array(w * h).fill(1e6);
  const path: number[] = [];
  for (const { points, from, takes } of legs) {
    const last = points.length - 1;
    points.forEach((i, k) => {
      const f = k / last;
      const t = (from + takes * (0.55 * f + 0.45 * f * f * (3 - 2 * f))) / total; // eases in and out of each stroke
      when[i] = t;
      away[i] = 0;
      if (k % 3 === 0 || k === last) {
        // average out the pixel staircase, so the pencil glides
        let sx = 0, sy = 0, n = 0;
        for (let j = Math.max(0, k - 3); j <= Math.min(last, k + 3); j++, n++) {
          sx += X(points[j]);
          sy += Y(points[j]);
        }
        path.push((sx / n + 0.5) / w, (sy / n + 0.5) / h, t, k ? 1 : 0);
      }
    });
  }
  yield;
  const spread = (i: number, j: number, d: number) => {
    if (away[j] + d >= away[i]) return;
    away[i] = away[j] + d;
    when[i] = when[j];
  };
  for (let y = 1; y < h; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      spread(i, i - 1, 1);
      spread(i, i - w, 1);
      spread(i, i - w - 1, 1.414);
      spread(i, i - w + 1, 1.414);
    }
    if (y % 100 === 0) yield;
  }
  for (let y = h - 2; y >= 0; y--) {
    for (let x = w - 2; x > 0; x--) {
      const i = y * w + x;
      spread(i, i + 1, 1);
      spread(i, i + w, 1);
      spread(i, i + w + 1, 1.414);
      spread(i, i + w - 1, 1.414);
    }
    if (y % 100 === 0) yield;
  }

  const times = new Uint8Array(w * h * 2);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + Math.min(w - 2, Math.max(1, x));
      const late = away[i] < 3 ? 0 : Math.min(0.08, (away[i] / w) * 1.1);
      const v = Math.min(65535, Math.round(Math.min(0.985, when[i] + late) * 65535));
      times[(y * w + x) * 2] = v >> 8;
      times[(y * w + x) * 2 + 1] = v & 255;
    }
    if (y % 150 === 0) yield;
  }
  const seconds = Math.min(6.3, Math.max(4.5, ink / Math.max(w, h * 0.8) / PACE));
  return { times, width: w, height: h, path: new Float32Array(path), seconds };
}

/** Where the pencil is at a moment of the drawing, and how high it is off the paper (0..1, on a hop). */
export function pencilAt(path: Float32Array, t: number) {
  let lo = 0, hi = path.length / 4 - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid * 4 + 2] <= t) lo = mid;
    else hi = mid;
  }
  const a = lo * 4, b = hi * 4;
  let f = Math.min(1, Math.max(0, (t - path[a + 2]) / Math.max(1e-6, path[b + 2] - path[a + 2])));
  const hop = path[b + 3] === 0;
  if (hop) f = f * f * (3 - 2 * f);
  return { x: path[a] + (path[b] - path[a]) * f, y: path[a + 1] + (path[b + 1] - path[a + 1]) * f, lift: hop ? Math.sin(f * Math.PI) : 0 };
}
