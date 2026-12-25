// Everything that moves in the entrance: the pencil writes a greeting and traces the room, then
// its colour fades in. It runs in a worker where the browser allows, so loading the 3D room
// (which keeps the page itself busy) cannot make it stutter; otherwise the same code runs on the page.

import { LINE, widthOf, write, type Point, type Stroke } from "./lettering";
import { createReveal } from "./reveal";
import { pencilAt, TRACE_SIZE, traceSketch, type Sketch } from "./sketch";

export type Size = { width: number; height: number; dpr: number };
/** `quick`: seen before, or here for one section. `still`: no motion at all. */
export type Mode = "full" | "quick" | "still";
export type ToStage =
  | { type: "size"; size: Size }
  | { type: "room"; lines: ImageBitmap; painted: ImageBitmap };
/** waiting: written, but the room is still loading. drawing: the pencil sets off. wake: the live room should run
 *  again. lamp: click. done: lift the paper. */
export type StageEvent = "alive" | "waiting" | "drawing" | "wake" | "lamp" | "done";
type Canvas = HTMLCanvasElement | OffscreenCanvas;

const GRAPHITE = "#3d3940";
const CLAY = "#c4603f";
// Also in <PencilEntrance>, for screen readers.
const HELLO = "Hi,";
const GREETING = `${HELLO} I'm Abhi`;
/** Unhurried: well under a fifth of the speed at which the pencil later sketches the room. */
const HELLO_SECONDS = 1.15;
/** A breath after "Hi,". The hand never stops in it (that looks like a stutter): it lifts away and drifts over. */
const PAUSE = 1.3;
const NAME_SECONDS = 2.2;
const WRITING_SECONDS = HELLO_SECONDS + PAUSE + NAME_SECONDS;
/** Just enough to lift the pencil before the room begins. */
const READ = 0.15;
/** On a quick visit the greeting is already written. It stays at least this long… */
const QUICK_HOLD = 1;
/** …and after this long, it is worth saying that the room is still loading. */
const QUICK_WAIT = 2.2;
const FLIGHT = 0.75;
const PAINT_SECONDS = { full: 1.9, quick: 0.9 };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v: number) => {
  const f = clamp(v);
  return f * f * (3 - 2 * f);
};
const mix = (a: number, b: number, f: number) => a + (b - a) * f;

const pencilArt = [
  ["M4 60 9 44 20 55Z", "#e9c9a0"],
  ["M4 60 6 53.5 10.5 58Z", GRAPHITE],
  ["M9 44 46 7 57 18 20 55Z", CLAY],
  ["M12.7 47.7 49.7 10.7 53.3 14.3 16.3 51.3Z", "#d98058"],
  ["M46 7 50 3Q53 0 56 3L61 8Q64 11 61 14L57 18Z", "#d9a7a0"],
];
type Leg = { stroke: Stroke; width: number; from: number; takes: number; hop: number };

/** Times a line of writing, stroke by stroke, to last `seconds` from `start`. `calm` is how much longer to take
 *  over a given stroke, so that the hand slows into a breath and out of it. */
function pace(strokes: Stroke[], width: number, start: number, firstHop: number, seconds: number, calm: Record<number, number>): Leg[] {
  const weights = strokes.map((s, i) => s.length ** 0.8 * (calm[i] ?? 1));
  const HOP = 0.45; // a hop to the next stroke, against the time an average stroke takes
  const average = weights.reduce((sum, w) => sum + w, 0) / strokes.length;
  const unit = seconds / (average * (strokes.length + HOP * (strokes.length - 1)));
  let at = start;
  return strokes.map((stroke, i) => {
    const hop = i ? HOP * average * unit : firstHop;
    const leg = { stroke, width, from: at + (i ? hop : 0), takes: weights[i] * unit, hop };
    at = leg.from + leg.takes;
    return leg;
  });
}

/** Where the tip is `t` seconds into the writing. */
function writingAt(legs: Leg[], t: number): { tip: Point; lift: number } {
  let tip = legs[0].stroke.points[0];
  for (const leg of legs) {
    if (t >= leg.from) {
      tip = pointAt(leg.stroke, drawnOf(leg, t));
      continue;
    }
    if (t > leg.from - leg.hop) {
      const next = leg.stroke.points[0];
      if (leg.hop === PAUSE) return breathAt(tip, next, (t - leg.from + leg.hop) / leg.hop);
      const h = ease((t - leg.from + leg.hop) / leg.hop);
      return { tip: [mix(tip[0], next[0], h), mix(tip[1], next[1], h)], lift: Math.sin(h * Math.PI) };
    }
    break;
  }
  return { tip, lift: 0 };
}
/** The breath, `f` of the way through: up and away from `from`, slowly over the gap, and down to rest on `to`. */
function breathAt(from: Point, to: Point, f: number): { tip: Point; lift: number } {
  const across = to[0] - from[0], rise = Math.abs(to[1] - from[1]);
  const via: Point[] = [from, [from[0] + across * 0.35, from[1] - rise * 0.15], [to[0] - across * 0.25, to[1] - rise * 0.75], to];
  const e = ease(f ** 0.8); // leaves readily, arrives gently
  const at = (i: 0 | 1) => (1 - e) ** 3 * via[0][i] + 3 * e * (1 - e) ** 2 * via[1][i] + 3 * e * e * (1 - e) * via[2][i] + e ** 3 * via[3][i];
  return { tip: [at(0), at(1)], lift: Math.sin(Math.PI * f ** 0.85) ** 1.3 * 1.3 };
}
/** How much of a stroke is on the paper. */
const drawnOf = ({ stroke, from, takes }: Leg, t: number) => {
  const f = clamp((t - from) / takes);
  return stroke.length * mix(f, ease(f), 0.5);
};

function pointAt({ points, along }: Stroke, length: number): Point {
  let i = 1;
  while (i < points.length - 1 && along[i] < length) i++;
  const f = clamp((length - along[i - 1]) / (along[i] - along[i - 1] || 1));
  return [mix(points[i - 1][0], points[i][0], f), mix(points[i - 1][1], points[i][1], f)];
}

/** A small copy of the line picture, to trace. */
function outlinesOf(lines: ImageBitmap): [Uint8ClampedArray, number, number] {
  const s = TRACE_SIZE / Math.max(lines.width, lines.height);
  const w = Math.round(lines.width * s), h = Math.round(lines.height * s);
  const small: Canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
  const c = small.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
  c.drawImage(lines, 0, 0, w, h);
  return [c.getImageData(0, 0, w, h).data, w, h];
}

export function createStage(paper: Canvas, tools: Canvas, mode: Mode, first: Size, tell: (event: StageEvent) => void) {
  const reveal = createReveal(paper);
  const ctx = tools.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const pencil = pencilArt.map(([d, fill]) => ({ path: new Path2D(d), fill }));

  let size = first;
  let legs: Leg[] = [];

  const resize = (next: Size) => {
    size = next;
    const { width: w, height: h, dpr } = size;
    for (const c of [paper, tools]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    // Same measures as .entrance.by-hand .entrance-title in globals.css.
    const big = Math.min(600, w * 0.84) / widthOf(GREETING);
    const strokes = write(GREETING, w / 2, h * 0.4 - (LINE.height * big) / 2, big);
    const hello = write(HELLO, 0, 0, 1).length;
    legs = [
      ...pace(strokes.slice(0, hello), 8.5 * big, 0, 0, HELLO_SECONDS, { [hello - 1]: 2.2 }),
      ...pace(strokes.slice(hello), 8.5 * big, HELLO_SECONDS + PAUSE, PAUSE, NAME_SECONDS, { 0: 2.4, 1: 1.5, 2: 1.2 }),
    ];
  };
  resize(first);

  // ---- state ----
  let room = false;
  const unpacking: (() => void)[] = []; // the room's pictures, one step a frame so the pencil never hitches
  let planning: Generator<void, Sketch | null> | null = null;
  let sketch: Sketch | null = null;
  let written = mode === "full" ? 0 : WRITING_SECONDS; // seconds of writing done
  let shownFor = 0;
  let drawing = -1; // seconds since the pencil set off
  let raised = 0; // how far the pencil has been lifted while it waits
  let tip: Point = [0, 0], leaving: Point | null = null, tilt = 0;
  const told = new Set<StageEvent>();
  const say = (event: StageEvent) => {
    if (told.has(event)) return;
    told.add(event);
    tell(event);
  };

  // ---- drawing on the tools canvas ----
  const line = ({ points, along }: Stroke, length: number, width: number, color: string) => {
    if (length <= 0) return;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    let i = 1;
    for (; i < points.length && along[i] <= length; i++) ctx.lineTo(points[i][0], points[i][1]);
    if (i < points.length) {
      const f = (length - along[i - 1]) / (along[i] - along[i - 1]);
      ctx.lineTo(mix(points[i - 1][0], points[i][0], f), mix(points[i - 1][1], points[i][1], f));
    }
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const tool = (art: typeof pencil, x: number, y: number, turn: number, scale: number, lift: number, alpha = 1) => {
    if (alpha <= 0) return;
    for (const shadow of [true, false]) {
      ctx.save();
      ctx.globalAlpha = alpha * (shadow ? 0.13 : 1);
      ctx.translate(x + (shadow ? 5 + lift * 12 : 0), y + (shadow ? 5 + lift * 14 : -lift * 12));
      ctx.rotate(turn);
      ctx.scale(scale, scale);
      ctx.translate(-4, -60); // the tip of the tool sits on the point
      if (shadow) {
        ctx.fillStyle = "#2a2430";
        ctx.fill(art[2].path);
        ctx.fill(art[0].path);
      } else
        for (const { path, fill } of art) {
          ctx.fillStyle = fill;
          ctx.fill(path);
        }
      ctx.restore();
    }
  };

  const page = (alpha: number) => {
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const leg of legs) line(leg.stroke, drawnOf(leg, written), leg.width, GRAPHITE);
    ctx.restore();
  };

  let last = 0, raf = 0, stopped = false;
  const frame = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    // Never skip ahead by more than a moment, so every stroke is seen.
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;

    unpacking.shift()?.();
    // Plan the strokes a few milliseconds at a time.
    if (planning) {
      const until = performance.now() + 5;
      while (planning && performance.now() < until) {
        const step = planning.next();
        if (!step.done) continue;
        planning = null;
        sketch = step.value;
        if (sketch) reveal?.plan(sketch);
      }
    }

    const toolScale = size.width < 760 ? 0.95 : 1.3;
    ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.lineCap = ctx.lineJoin = "round";

    if (mode === "still") {
      reveal?.draw({ pen: 0, paint: 0 });
      page(1);
      say("waiting");
      return;
    }

    // ---- the first page: the greeting ----
    if (drawing < 0) {
      shownFor += dt;
      written = Math.min(WRITING_SECONDS, written + dt);
      const ready = room && !unpacking.length && !planning;
      const enough = mode === "quick" ? QUICK_HOLD : WRITING_SECONDS + READ;
      if (!ready && shownFor > (mode === "quick" ? QUICK_WAIT : enough)) {
        say("waiting");
        raised += (0.8 + Math.sin(now / 420) * 0.2 - raised) * Math.min(1, dt * 4);
      }
      let lift = raised;
      if (written < WRITING_SECONDS) ({ tip, lift } = writingAt(legs, written));
      reveal?.draw({ pen: 0, paint: 0 });
      page(mode === "quick" ? ease(shownFor / 0.4) : 1);
      tilt += (Math.sin(now / 260) * 0.05 - tilt) * Math.min(1, dt * 10);
      tool(pencil, tip[0], tip[1], tilt, toolScale, lift, mode === "quick" ? 0 : 1);
      if (ready && shownFor > enough) {
        drawing = 0;
        leaving = tip;
        say("drawing");
      }
      return;
    }

    // ---- the room ----
    drawing += dt;
    const byHand = mode === "full" && sketch;
    const flight = byHand ? FLIGHT : 0;
    const sketching = byHand ? sketch!.seconds : 0.75;
    const p = clamp((drawing - flight) / sketching);
    const pen = byHand ? mix(p, ease(p), 0.3) : ease(p) * 0.999 + 0.001;
    const paintFrom = byHand ? flight + sketching + 0.2 : 0.55;
    const paintTakes = PAINT_SECONDS[byHand ? "full" : "quick"];
    const q = clamp((drawing - paintFrom) / paintTakes);
    const paint = ease(q);
    reveal?.draw({ pen: drawing > flight ? pen : 0, paint });
    page(1 - ease(drawing / (byHand ? 0.7 : 0.35)));

    if (byHand && leaving) {
      const goal = pencilAt(sketch!.path, pen);
      let x = goal.x * size.width, y = goal.y * size.height, lift = goal.lift * 0.7, alpha = 1;
      if (drawing < flight) {
        const f = ease(drawing / flight);
        lift = Math.sin(f * Math.PI) * 2 + raised * (1 - f);
        x = mix(leaving[0], x, f);
        y = mix(leaving[1], y, f);
      }
      if (p >= 1) {
        const out = ease((drawing - flight - sketching) / 0.45); // off the sheet
        x += out * 90;
        y -= out * 60;
        lift = out * 2;
        alpha = 1 - out;
      }
      // it leans gently into the direction it is travelling
      tilt += (clamp((x - tip[0]) * 0.012, -0.2, 0.2) - tilt) * Math.min(1, dt * 6);
      tip = [x, y];
      tool(pencil, x, y, tilt, toolScale, lift, alpha);
    }

    const after = drawing - paintFrom - paintTakes;
    if (after >= 0) say("wake");
    if (after > 0.2) say("lamp");
    if (after > 0.4) {
      say("done");
      cancelAnimationFrame(raf);
      stopped = true;
    }
  };
  raf = requestAnimationFrame(frame);
  tell("alive");

  return {
    receive(message: ToStage) {
      if (message.type === "size") {
        if (!room) resize(message.size); // once captured, the picture simply stretches with the window
      } else if (!room) {
        room = true;
        const { lines, painted } = message;
        const rest = () => {}; // an empty frame, for the graphics card to catch up
        unpacking.push(
          () => reveal?.picture("lines", lines),
          rest,
          () => {
            reveal?.picture("painted", painted);
            painted.close();
          },
          rest,
          () => {
            if (mode === "full") planning = traceSketch(...outlinesOf(lines));
            lines.close();
          },
        );
      }
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      reveal?.dispose();
    },
  };
}
