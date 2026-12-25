// A small handwriting alphabet: each letter as pen strokes, in the order a hand would write them (centre lines
// of the Caveat font). Only the letters the entrance needs; add more here to change its words.

export type Point = [number, number];
export type Stroke = { points: Point[]; along: number[]; length: number };

/** Letters sit on a line at y = 150 and reach up to about y = 5. `w` is the space each one takes. */
const LETTERS: Record<string, { w: number; strokes: Point[][] }> = {
  A: { w: 101, strokes: [[[17, 155], [28, 128], [40, 103], [52, 81], [66, 58], [80, 36], [88, 26], [95, 23], [101, 27], [102, 37], [99, 66], [96, 96], [94, 125], [94, 142], [97, 149]], [[36, 100], [52, 97], [70, 95], [84, 94], [97, 94]]] },
  b: { w: 87.6, strokes: [[[65, 22], [64, 30], [56, 48], [47, 70], [39, 92], [35, 108], [32, 124], [36, 111], [47, 104], [59, 95], [69, 89], [80, 87], [88, 91], [90, 101], [85, 115], [73, 127], [57, 137], [45, 141], [34, 139]]] },
  h: { w: 93.4, strokes: [[[58, 24], [57, 32], [49, 56], [39, 84], [31, 106], [27, 128], [31, 122], [41, 115], [51, 106], [63, 98], [76, 95], [83, 100], [83, 113], [82, 125], [85, 131], [91, 132], [99, 130]]] },
  i: { w: 38, strokes: [[[37, 91], [36, 100], [31, 117], [26, 133], [26, 143]], [[50, 48], [50, 53], [46, 58], [41, 57]]] },
  H: { w: 113.4, strokes: [[[70, 13], [69, 20], [59, 42], [50, 65], [43, 88], [36, 110], [29, 135], [23, 157]], [[137, 25], [130, 42], [121, 68], [113, 92], [106, 116], [100, 138], [96, 154]], [[44, 87], [62, 86.5], [85, 86], [112, 85.5]]] },
  ",": { w: 39.6, strokes: [[[28, 128], [28, 138], [25, 148], [18, 157], [9, 163]]] },
  I: { w: 80.6, strokes: [[[45, 37], [60, 34], [78, 31], [95, 28], [115, 28]], [[77, 32], [73, 52], [66, 76], [58, 100], [51, 122], [45, 147]], [[14, 148.5], [34, 148], [56, 147], [83, 146]]] },
  "'": { w: 23.4, strokes: [[[50, 19], [52, 28], [48, 42], [42, 53], [35, 59]]] },
  m: { w: 112.6, strokes: [[[39, 80], [38, 88], [33, 102], [29, 118], [26, 138], [31, 122], [43, 114], [54, 104], [64, 99], [72, 98], [74, 104], [72, 117], [66, 134], [72, 122], [83, 115], [94, 107], [104, 105], [108, 111], [109, 123], [111, 134], [116, 138], [123, 137]]] },
};
const SPACE = 48;
/** The height a line of writing takes up. */
export const LINE = { top: 5, height: 160 };

export const widthOf = (text: string) => [...text].reduce((w, c) => w + (LETTERS[c]?.w ?? SPACE), 0);

/** Writes `text` centred on x, with the top of the line at y, `k` times the size above. */
export function write(text: string, middle: number, y: number, k: number): Stroke[] {
  // The letters slant, so centre what is actually drawn rather than the space the letters take.
  let at = 0, left = Infinity, right = -Infinity;
  for (const c of text) {
    for (const [a] of (LETTERS[c]?.strokes ?? []).flat()) {
      left = Math.min(left, at + a);
      right = Math.max(right, at + a);
    }
    at += LETTERS[c]?.w ?? SPACE;
  }
  let x = middle - ((left + right) / 2) * k;
  const strokes: Stroke[] = [];
  for (const c of text) {
    for (const s of LETTERS[c]?.strokes ?? []) strokes.push(smooth(s.map(([a, b]) => [x + a * k, y + (b - LINE.top) * k] as Point), 2.5 * k));
    x += (LETTERS[c]?.w ?? SPACE) * k;
  }
  return strokes;
}

/** Rounds the corners off a list of points and measures it. */
export function smooth(p: Point[], step = 2.5): Stroke {
  const points: Point[] = [p[0]];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], before = p[i - 1] ?? a, after = p[i + 2] ?? b;
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const at = (k: 0 | 1) => 0.5 * (2 * a[k] + (b[k] - before[k]) * t + (2 * before[k] - 5 * a[k] + 4 * b[k] - after[k]) * t2 + (3 * a[k] - before[k] - 3 * b[k] + after[k]) * t3);
      points.push([at(0), at(1)]);
    }
  }
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, along, length: along[along.length - 1] };
}
