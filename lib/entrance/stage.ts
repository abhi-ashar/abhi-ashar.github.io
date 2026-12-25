// Everything that moves in the entrance: the pencil writes the name, shades in the loading bar and traces
// the room, then a brush paints it. It runs in a worker where the browser allows, so loading the 3D room
// (which keeps the page itself busy) cannot make it stutter; otherwise the same code runs on the page.

import { NAME, NAME_BOX, smooth, type Point, type Stroke } from "./name";
import { createReveal, wetEdge } from "./reveal";
import { pencilAt, TRACE_SIZE, traceSketch, type Sketch } from "./sketch";

export type Size = { width: number; height: number; dpr: number };
/** `quick`: seen before, or here for one section. `still`: no motion at all. */
export type Mode = "full" | "quick" | "still";
export type ToStage =
  | { type: "size"; size: Size }
  | { type: "progress"; value: number }
  | { type: "room"; lines: ImageBitmap; painted: ImageBitmap };
/** drawing: the pencil sets off. wake: the live room should run again. lamp: click. done: lift the paper. */
export type FromStage = "alive" | "drawing" | "wake" | "lamp" | "done";
type Canvas = HTMLCanvasElement | OffscreenCanvas;

const GRAPHITE = "#3d3940";
const CLAY = "#c4603f";
const NAME_SECONDS = { full: 1.9, quick: 0.6, still: 0 };
/** The bar takes at least this long to shade in, which also hides the last of the loading. */
const BAR_SECONDS = 1.4;
/** How long a quick visit waits, name written, before a loading bar is worth showing. */
const QUICK_WAIT = 1.8;
const FLIGHT = 0.75;
const PAINT_SECONDS = { full: 2.1, quick: 0.9 };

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
const brushArt = [
  ["M4 60C5 50 9 45 14 41L23 50C19 55 14 59 4 60Z", "#4f7f86"],
  ["M14 41 20 35 29 44 23 50Z", "#c9b27a"],
  ["M20 35 52 5Q57 1 60 4T59 12L29 44Z", "#7a4a35"],
  ["M23.5 38 55 7Q57 5.5 58 6.5L26 40.5Z", "#a56a4c"],
];

/** A line of strokes played one after another: where the tip is, and how much of each stroke is down. */
function timetable(strokes: Stroke[], hop: number) {
  let total = 0;
  const legs = strokes.map((stroke, i) => {
    const from = total + (i ? hop : 0);
    total = from + stroke.length ** 0.8;
    return { stroke, from, takes: stroke.length ** 0.8 };
  });
  return {
    at(f: number) {
      const t = f * total;
      let tip = strokes[0].points[0], lift = 0;
      const drawn = legs.map(({ stroke, from, takes }, i) => {
        const k = clamp((t - from) / takes);
        if (t >= from) {
          tip = pointAt(stroke, stroke.length * mix(k, ease(k), 0.6));
          lift = 0;
        } else if (i && t > from - hop) {
          const h = ease((t - from + hop) / hop);
          const a = tip, b = stroke.points[0];
          tip = [mix(a[0], b[0], h), mix(a[1], b[1], h)];
          lift = Math.sin(h * Math.PI);
        }
        return t >= from ? stroke.length * mix(k, ease(k), 0.6) : 0;
      });
      return { tip, lift, drawn };
    },
  };
}

function pointAt({ points, along }: Stroke, length: number): Point {
  let i = 1;
  while (i < points.length - 1 && along[i] < length) i++;
  const f = clamp((length - along[i - 1]) / (along[i] - along[i - 1] || 1));
  return [mix(points[i - 1][0], points[i][0], f), mix(points[i - 1][1], points[i][1], f)];
}

export function createStage(paper: Canvas, tools: Canvas, mode: Mode, first: Size, tell: (event: FromStage) => void) {
  const reveal = createReveal(paper);
  const ctx = tools.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  const pencil = pencilArt.map(([d, fill]) => ({ path: new Path2D(d), fill }));
  const brush = brushArt.map(([d, fill]) => ({ path: new Path2D(d), fill }));

  let size = first;
  let k = 1; // pixels per unit of the written name
  let corner: Point = [0, 0];
  let bar = { x: 0, y: 0, w: 0, h: 0 };
  let barOutline = smooth([[0, 0], [1, 0]]);
  let shade = smooth([[0, 0], [1, 0]]);
  const writing = timetable(NAME, 34);

  const resize = (next: Size) => {
    size = next;
    const { width: w, height: h, dpr } = size;
    for (const c of [paper, tools]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    // Same measures as .entrance.by-hand .entrance-title in globals.css.
    const nameWidth = Math.min(560, w * 0.82);
    k = nameWidth / NAME_BOX.w;
    corner = [(w - nameWidth) / 2 - NAME_BOX.x * k, h * 0.4 - (NAME_BOX.y + NAME_BOX.h / 2) * k];
    const bw = Math.min(340, w * 0.62), bh = 20;
    bar = { x: (w - bw) / 2, y: h * 0.4 + (NAME_BOX.h / 2) * k + 34, w: bw, h: bh };
    const { x, y } = bar;
    barOutline = smooth([[x + 3, y + 1], [x + bw * 0.3, y - 1], [x + bw * 0.7, y + 1], [x + bw - 4, y], [x + bw + 1, y + 6], [x + bw, y + bh - 5], [x + bw - 6, y + bh], [x + bw * 0.6, y + bh + 1.5], [x + bw * 0.25, y + bh - 0.5], [x + 5, y + bh], [x, y + bh - 6], [x - 0.5, y + 6], [x + 5, y]]);
    // slanted back-and-forth shading, a little uneven like a real hand
    const zig: Point[] = [];
    const n = Math.round(bw / 6.5);
    for (let i = 0; i <= n; i++) {
      const wobble = Math.sin(i * 12.9) * 1.1;
      const slant = i % 2 ? 4 : -4;
      zig.push([clamp(x + 6 + ((bw - 12) * i) / n + slant, x + 5, x + bw - 5), i % 2 ? y + 5 + wobble : y + bh - 5 + wobble]);
    }
    const along = [0];
    for (let i = 1; i < zig.length; i++) along.push(along[i - 1] + Math.hypot(zig[i][0] - zig[i - 1][0], zig[i][1] - zig[i - 1][1]));
    shade = { points: zig, along, length: along[along.length - 1] };
  };
  resize(first);

  // ---- state ----
  let progress = 0; // of the download, 0..1
  let room = false;
  let planning: Generator<void, Sketch | null> | null = null;
  let sketch: Sketch | null = null;
  let written = 0, outlined = 0, shaded = 0, waited = 0, drawing = -1; // seconds since the pencil set off
  let tip: Point = [0, 0], leaving: Point | null = null, tilt = 0;
  const told = new Set<FromStage>();
  const say = (event: FromStage) => {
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
    ctx.save();
    ctx.translate(corner[0], corner[1]);
    ctx.scale(k, k);
    const { drawn } = writing.at(written);
    NAME.forEach((stroke, i) => line(stroke, drawn[i], 8.5, GRAPHITE));
    ctx.restore();
    line(shade, shaded * shade.length, 5.5, "rgba(196, 96, 63, 0.82)");
    line(barOutline, outlined * barOutline.length, 2.2, GRAPHITE);
    ctx.restore();
  };

  let last = 0, raf = 0, stopped = false;
  const frame = (now: number) => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    // Never skip ahead by more than a moment, so every stroke is seen.
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;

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
      written = 1;
      reveal?.draw({ pen: 0, paint: 0, brushY: 0 });
      page(1);
      return;
    }

    // ---- the first page: the name, then the loading bar ----
    if (drawing < 0) {
      written = Math.min(1, written + dt / NAME_SECONDS[mode]);
      const ready = room && !planning;
      let lift = 0;
      if (written < 1) {
        const w = writing.at(written);
        tip = [corner[0] + w.tip[0] * k, corner[1] + w.tip[1] * k];
        lift = w.lift;
      } else if (mode === "full" || (waited += dt) > QUICK_WAIT) {
        // (a quick visit only gets the bar if loading turns out to be slow)
        if (outlined < 1) {
          leaving ??= tip;
          waited += dt;
          const go = clamp((waited - (mode === "quick" ? QUICK_WAIT : 0)) / 0.35);
          if (go < 1) {
            const [x, y] = barOutline.points[0];
            tip = [mix(leaving[0], x, ease(go)), mix(leaving[1], y, ease(go))];
            lift = Math.sin(ease(go) * Math.PI);
          } else {
            outlined = Math.min(1, outlined + dt / 0.55);
            tip = pointAt(barOutline, outlined * barOutline.length);
          }
        } else {
          // Real progress, but never quite still: it creeps on while the browser is busy.
          waited += dt;
          const goal = ready ? 1 : 0.5 * progress + 0.42 * (1 - Math.exp(-waited / 3.5));
          const pace = clamp((goal - shaded) * 3.5, ready ? 0.3 : 0.015, 1 / BAR_SECONDS);
          shaded = Math.min(ready ? 1 : 0.96, shaded + dt * pace);
          tip = pointAt(shade, shaded * shade.length);
        }
      }
      reveal?.draw({ pen: 0, paint: 0, brushY: 0 });
      page(1);
      tilt += (Math.sin(now / 260) * 0.05 - tilt) * Math.min(1, dt * 10);
      tool(pencil, tip[0], tip[1], tilt, toolScale, lift);
      if (ready && written >= 1 && (mode === "quick" ? outlined === 0 || shaded > 0.9 : shaded >= 1)) {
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
    const paintFrom = byHand ? flight + sketching + 0.25 : 0.55;
    const paintTakes = PAINT_SECONDS[byHand ? "full" : "quick"];
    const q = clamp((drawing - paintFrom) / paintTakes);
    const paint = mix(q, ease(q), 0.5);
    const brushY = 0.5 - 0.36 * Math.cos(paint * Math.PI * 3);
    reveal?.draw({ pen: drawing > flight ? pen : 0, paint, brushY });
    page(1 - ease(drawing / (byHand ? 0.7 : 0.35)));

    if (byHand && leaving) {
      const goal = pencilAt(sketch!.path, pen);
      let x = goal.x * size.width, y = goal.y * size.height, lift = goal.lift * 0.7, alpha = 1;
      if (drawing < flight) {
        const f = ease(drawing / flight);
        lift = Math.sin(f * Math.PI) * 2;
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
      if (paint > 0) {
        const edge = wetEdge(paint, brushY);
        const turn = 0.22 * Math.sin(paint * Math.PI * 3);
        tool(brush, edge * size.width, brushY * size.height, turn, toolScale * 1.7, 0, clamp((1.12 - edge) / 0.1));
      }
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
      } else if (message.type === "progress") progress = message.value;
      else if (!room) {
        room = true;
        const { lines, painted } = message;
        reveal?.picture("lines", lines);
        reveal?.picture("painted", painted);
        if (mode === "full") {
          const s = TRACE_SIZE / Math.max(lines.width, lines.height);
          const w = Math.round(lines.width * s), h = Math.round(lines.height * s);
          const small: Canvas = typeof OffscreenCanvas === "undefined" ? Object.assign(document.createElement("canvas"), { width: w, height: h }) : new OffscreenCanvas(w, h);
          const c = small.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
          c.drawImage(lines, 0, 0, w, h);
          planning = traceSketch(c.getImageData(0, 0, w, h).data, w, h);
        }
        lines.close();
        painted.close();
      }
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      reveal?.dispose();
    },
  };
}
