// "Abhi Ashar" as pen strokes, in the order a hand would write them (centre lines of the Caveat letters).

export type Point = [number, number];
export type Stroke = { points: Point[]; along: number[]; length: number };

export const NAME_BOX = { x: 10, y: 26, w: 816, h: 160 };

const shift = (stroke: Point[], dx: number) => stroke.map(([x, y]) => [x + dx, y] as Point);
const A: Point[][] = [
  [[27, 175], [38, 148], [50, 123], [62, 101], [76, 78], [90, 56], [98, 46], [105, 43], [111, 47], [112, 57], [109, 86], [106, 116], [104, 145], [104, 162], [107, 169]],
  [[46, 120], [62, 117], [80, 115], [94, 114], [107, 114]],
];
const H: Point[] = [[257, 44], [256, 52], [248, 76], [238, 104], [230, 126], [226, 148], [230, 142], [240, 135], [250, 126], [262, 118], [275, 115], [282, 120], [282, 133], [281, 145], [284, 151], [290, 152], [298, 150]];

/** Rounds the corners off a list of points and measures it. */
export function smooth(p: Point[]): Stroke {
  const points: Point[] = [p[0]];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1], before = p[i - 1] ?? a, after = p[i + 2] ?? b;
    const steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.5));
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

export const NAME: Stroke[] = [
  ...A,
  [[176, 42], [175, 50], [167, 68], [158, 90], [150, 112], [146, 128], [143, 144], [147, 131], [158, 124], [170, 115], [180, 109], [191, 107], [199, 111], [201, 121], [196, 135], [184, 147], [168, 157], [156, 161], [145, 159]] as Point[],
  H,
  [[329, 111], [328, 120], [323, 137], [318, 153], [318, 163]] as Point[],
  [[342, 68], [342, 73], [338, 78], [333, 77]] as Point[],
  ...A.map((s) => shift(s, 368)),
  [[550, 116], [556, 108], [557, 99], [553, 93], [546, 92], [535, 97], [522, 107], [513, 120], [512, 132], [520, 142], [532, 150], [536, 158], [530, 163], [520, 165], [510, 163], [503, 161]] as Point[],
  shift(H, 350),
  [[719, 112], [715, 104], [706, 100], [697, 104], [686, 115], [674, 133], [667, 148], [668, 156], [676, 158], [688, 153], [702, 141], [713, 128], [719, 114], [718, 130], [721, 145], [728, 153], [738, 156]] as Point[],
  [[776, 97], [774, 104], [768, 117], [764, 131], [760, 145], [758, 158], [763, 136], [774, 126], [787, 116], [799, 109], [809, 106]] as Point[],
].map(smooth);
