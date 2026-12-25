"use client";

import { useProgress } from "@react-three/drei";
import { useEffect, useRef } from "react";
import { introKind, introStage, markNameWritten, quickVisit } from "@/lib/intro";
import { getSketch, pencilAt } from "@/lib/sketch";
import { useStore } from "@/lib/store";
import type { EntrancePhase } from "./Entrance";

// "Abhi Ashar" as pen strokes, in the order a hand would write them (centre lines of the Caveat letters).
type Point = [number, number];
const shift = (stroke: Point[], dx: number) => stroke.map(([x, y]) => [x + dx, y] as Point);
const A: Point[][] = [
  [[27, 175], [38, 148], [50, 123], [62, 101], [76, 78], [90, 56], [98, 46], [105, 43], [111, 47], [112, 57], [109, 86], [106, 116], [104, 145], [104, 162], [107, 169]],
  [[46, 120], [62, 117], [80, 115], [94, 114], [107, 114]],
];
const H: Point[][] = [
  [[257, 44], [256, 52], [248, 76], [238, 104], [230, 126], [226, 148], [230, 142], [240, 135], [250, 126], [262, 118], [275, 115], [282, 120], [282, 133], [281, 145], [284, 151], [290, 152], [298, 150]],
];
const LETTERS: Point[][] = [
  ...A,
  [[176, 42], [175, 50], [167, 68], [158, 90], [150, 112], [146, 128], [143, 144], [147, 131], [158, 124], [170, 115], [180, 109], [191, 107], [199, 111], [201, 121], [196, 135], [184, 147], [168, 157], [156, 161], [145, 159]],
  ...H,
  [[329, 111], [328, 120], [323, 137], [318, 153], [318, 163]],
  [[342, 68], [342, 73], [338, 78], [333, 77]],
  ...A.map((s) => shift(s, 368)),
  [[550, 116], [556, 108], [557, 99], [553, 93], [546, 92], [535, 97], [522, 107], [513, 120], [512, 132], [520, 142], [532, 150], [536, 158], [530, 163], [520, 165], [510, 163], [503, 161]],
  ...H.map((s) => shift(s, 350)),
  [[719, 112], [715, 104], [706, 100], [697, 104], [686, 115], [674, 133], [667, 148], [668, 156], [676, 158], [688, 153], [702, 141], [713, 128], [719, 114], [718, 130], [721, 145], [728, 153], [738, 156]],
  [[776, 97], [774, 104], [768, 117], [764, 131], [760, 145], [758, 158], [763, 136], [774, 126], [787, 116], [799, 109], [809, 106]],
];
const UNDERLINE: Point[] = [[58, 205], [210, 198], [400, 197], [600, 199], [782, 192]];

/** A smooth path through the points. */
const smooth = (p: Point[]) =>
  p.slice(1).reduce((d, b, i) => {
    const a = p[i], before = p[i - 1] ?? a, after = p[i + 2] ?? b;
    const c = [a[0] + (b[0] - before[0]) / 6, a[1] + (b[1] - before[1]) / 6, b[0] - (after[0] - a[0]) / 6, b[1] - (after[1] - a[1]) / 6];
    return `${d}C${c.map((v) => v.toFixed(1)).join(" ")} ${b.join(" ")}`;
  }, `M${p[0].join(" ")}`);
const STROKES = LETTERS.map(smooth);
const LINE = smooth(UNDERLINE);

const WRITE_SECONDS = 1.4;
const LIFT = 26; // how much writing time a hop to the next stroke costs, in path units

/**
 * The entrance, page side. One pencil does all of it: it writes the name on a sheet of animation paper,
 * underlines it as the room downloads, then crosses the sheet and traces the room's own outlines (the lines
 * appear in the 3D scene, in step, through `drawing` in scene/style/lab.tsx). A brush brings the colour.
 */
export function PencilEntrance({ phase, onSkip }: { phase: EntrancePhase; onSkip: () => void }) {
  const { progress, active } = useProgress();
  const set = useStore((s) => s.set);
  const touch = useStore((s) => s.touch);
  const ready = useStore((s) => s.sceneReady);
  const pct = ready ? 100 : active ? Math.round(progress) : Math.min(95, Math.max(5, Math.round(progress)));

  const sheet = useRef<HTMLDivElement>(null);
  const name = useRef<SVGSVGElement>(null);
  const pencil = useRef<SVGSVGElement>(null);
  const brush = useRef<SVGSVGElement>(null);
  const live = useRef({ pct, phase });
  useEffect(() => {
    live.current = { pct, phase };
  }, [pct, phase]);

  useEffect(() => {
    const paths = [...name.current!.querySelectorAll("path")];
    const under = paths.pop()!;
    const lengths = paths.map((p) => p.getTotalLength());
    const underLength = under.getTotalLength();
    const total = lengths.reduce((a, b) => a + b + LIFT, 0);
    const show = (p: SVGPathElement, length: number, drawn: number) => {
      p.style.strokeDasharray = `${Math.max(0, drawn)} ${length + 20}`;
      p.style.opacity = drawn > 0 ? "1" : "0";
    };
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pace = still ? 1000 : quickVisit() ? 3 : 1;

    let raf = 0, last = performance.now(), written = 0, underlined = 0, tilt = 0;
    let tip = { x: 0, y: 0 }, leaving: { x: number; y: number } | null = null;
    const place = (el: SVGSVGElement, x: number, y: number, turn: number, visible: boolean) => {
      el.style.transform = `translate(${x}px, ${y}px) rotate(${turn}deg)`;
      el.style.opacity = visible ? "1" : "0";
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Loading makes frames uneven; never skip ahead by more than a moment, so every stroke is seen.
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;
      const { phase, pct } = live.current;
      const box = sheet.current!.getBoundingClientRect();

      if (phase === "loading") {
        written = Math.min(total, written + (dt * pace * total) / WRITE_SECONDS);
        let left = written, at: DOMPoint | null = null, hop = 0;
        paths.forEach((p, k) => {
          show(p, lengths[k], Math.min(lengths[k], left));
          if (left > 0) {
            at = p.getPointAtLength(Math.min(lengths[k], left));
            const over = (left - lengths[k]) / LIFT;
            if (over > 0 && over < 1 && paths[k + 1]) {
              const next = paths[k + 1].getPointAtLength(0);
              at = new DOMPoint(at.x + (next.x - at.x) * over, at.y + (next.y - at.y) * over);
              hop = Math.sin(over * Math.PI);
            }
          }
          left -= lengths[k] + LIFT;
        });
        if (written >= total) {
          underlined = Math.min(pct / 100, underlined + dt * pace * 2.6);
          show(under, underLength, underlined * underLength);
          at = under.getPointAtLength(underlined * underLength);
          if (underlined >= 1) markNameWritten();
        }
        const matrix = name.current!.getScreenCTM();
        if (at && matrix) {
          const p = (at as DOMPoint).matrixTransform(matrix);
          tip = { x: p.x - box.left, y: p.y - box.top };
          const waiting = written >= total && underlined < 1 && underlined >= pct / 100;
          place(pencil.current!, tip.x, tip.y - hop * 10 - (waiting ? 5 + 4 * Math.sin(now / 160) : 0), Math.sin(now / 90) * 3, !still);
        }
        return;
      }

      const sketch = getSketch();
      if (phase === "done" || introKind() !== "pencil" || !sketch) {
        pencil.current!.style.opacity = "0";
        brush.current!.style.opacity = "0";
        if (phase === "done") cancelAnimationFrame(raf);
        return;
      }
      const { pen, paint } = introStage();
      leaving ??= tip;
      const goal = pencilAt(sketch.path, Math.max(0, pen));
      let x = goal.x * box.width, y = goal.y * box.height;
      if (pen < 0) {
        const f = 1 + pen / 0.119; // the flight from the name to the first line
        const ease = f <= 0 ? 0 : f * f * (3 - 2 * f);
        x = leaving.x + (x - leaving.x) * ease;
        y = leaving.y + (y - leaving.y) * ease - Math.sin(ease * Math.PI) * 60;
      }
      // it leans into the direction it is travelling
      tilt += (Math.max(-16, Math.min(16, (x - tip.x) * 0.25)) - tilt) * Math.min(1, dt * 14);
      tip = { x, y };
      place(pencil.current!, x, y - (pen >= 0 && !goal.down ? 8 : 0), tilt, pen < 1);

      // The brush works up and down along the wet edge (`front` in lab.tsx).
      const down = 0.5 - 0.5 * Math.cos(paint * Math.PI * 7);
      const edge = (paint * 1.42 - 0.2 - 0.1 * down) / 0.88;
      place(brush.current!, edge * box.width, (0.08 + 0.84 * down) * box.height, 14 * Math.sin(paint * Math.PI * 7), paint > 0 && edge < 1.05);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div ref={sheet} className={`entrance by-hand ${phase}`} aria-hidden={phase === "done"} onPointerDown={phase === "done" ? undefined : onSkip}>
      <svg className="pegs" viewBox="0 0 420 30" aria-hidden>
        <rect x="6" y="9" width="58" height="12" rx="6" />
        <circle cx="210" cy="15" r="11" />
        <rect x="356" y="9" width="58" height="12" rx="6" />
      </svg>
      <div className="entrance-title">
        <svg ref={name} className="written-name" viewBox="10 26 816 190" role="img" aria-label="Abhi Ashar">
          {STROKES.map((d, i) => (
            <path key={i} d={d} />
          ))}
          <path className="underline" d={LINE} />
        </svg>
        <p className="entrance-note" role="progressbar" aria-label="Loading the room" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          {ready ? "Ready to draw" : `Sharpening pencils · ${pct}%`}
        </p>
        <button
          className="entrance-text"
          tabIndex={phase === "loading" ? 0 : -1}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => set({ textMode: true })}
        >
          Read the text version instead
        </button>
      </div>
      <svg ref={brush} className="tool" viewBox="0 0 64 64" aria-hidden>
        <path d="M4 60C5 50 9 45 14 41L23 50C19 55 14 59 4 60Z" fill="#4f7f86" />
        <path d="M14 41 20 35 29 44 23 50Z" fill="#c9b27a" />
        <path d="M20 35 52 5Q57 1 60 4T59 12L29 44Z" fill="#7a4a35" />
        <path d="M23.500 38 55 7Q57 5.500 58 6.500L26 40.500Z" fill="#a56a4c" />
      </svg>
      <svg ref={pencil} className="tool" viewBox="0 0 64 64" aria-hidden>
        <path d="M4 60 9 44 20 55Z" fill="#e9c9a0" />
        <path d="M4 60 6 53.5 10.5 58Z" fill="#3d3940" />
        <path d="M9 44 46 7 57 18 20 55Z" fill="#c4603f" />
        <path d="M12.7 47.7 49.7 10.7 53.3 14.3 16.3 51.3Z" fill="#d98058" />
        <path d="M46 7 50 3Q53 0 56 3L61 8Q64 11 61 14L57 18Z" fill="#d9a7a0" />
      </svg>
      <p className="entrance-skip" aria-hidden>
        {touch ? "Tap" : "Click"} to skip
      </p>
    </div>
  );
}
