"use client";

import { useProgress } from "@react-three/drei";
import { useEffect, useRef, useState } from "react";
import { openStage } from "@/lib/entrance/open";
import type { StageEvent } from "@/lib/entrance/stage";
import { quickVisit, whenPictured } from "@/lib/intro";
import { useStore } from "@/lib/store";
import type { EntrancePhase } from "./Entrance";

/**
 * The entrance, page side: a sheet of animation paper. The pencil, the name, the loading bar and the drawing
 * are all played by lib/entrance; this holds the words around them and passes on how loading is going.
 */
export function PencilEntrance({ phase, onSkip, onStage }: { phase: EntrancePhase; onSkip: () => void; onStage: (event: StageEvent) => void }) {
  const { progress, active } = useProgress();
  const set = useStore((s) => s.set);
  const touch = useStore((s) => s.touch);
  const ready = useStore((s) => s.sceneReady);
  const pct = ready ? 100 : active ? Math.round(progress) : Math.min(95, Math.max(5, Math.round(progress)));

  const [bar, setBar] = useState(0); // what the pencil has shaded in so far, in step with the drawing

  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<ReturnType<typeof openStage> | null>(null);
  const tell = useRef(onStage);
  useEffect(() => {
    tell.current = onStage;
  }, [onStage]);

  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const s = openStage(host.current!, still ? "still" : quickVisit() ? "quick" : "full", (event) =>
      typeof event === "number" ? setBar(event) : tell.current(event),
    );
    stage.current = s;
    let gone = false;
    void whenPictured.then(({ lines, painted }) => {
      if (!gone) s.send({ type: "room", lines, painted }, [lines, painted]);
    });
    return () => {
      gone = true;
      stage.current = null;
      s.close();
    };
  }, []);
  useEffect(() => stage.current?.send({ type: "progress", value: pct / 100 }), [pct]);
  // Once the paper has lifted, let go of the canvases.
  useEffect(() => {
    if (phase !== "done") return;
    const t = setTimeout(() => stage.current?.close(), 1200);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <div className={`entrance by-hand ${phase}`} aria-hidden={phase === "done"} onPointerDown={phase === "done" ? undefined : onSkip}>
      <div ref={host} className="entrance-stage" aria-hidden />
      <svg className="pegs" viewBox="0 0 420 30" aria-hidden>
        <rect x="6" y="9" width="58" height="12" rx="6" />
        <circle cx="210" cy="15" r="11" />
        <rect x="356" y="9" width="58" height="12" rx="6" />
      </svg>
      <div className="entrance-title">
        <p className="sr-only">Abhi Ashar</p>
        <p className="entrance-note" role="progressbar" aria-label="Loading the room" aria-valuenow={bar} aria-valuemin={0} aria-valuemax={100}>
          Loading… {bar > 0 && <span>{bar}%</span>}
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
      <p className="entrance-skip" aria-hidden>
        {touch ? "Tap" : "Click"} to skip
      </p>
    </div>
  );
}
