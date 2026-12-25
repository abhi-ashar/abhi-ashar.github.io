"use client";

import { useProgress } from "@react-three/drei";
import { useStore } from "@/lib/store";

export type EntrancePhase = "loading" | "drawing" | "done";

/**
 * The entrance, page side: a sheet of animation paper on its peg bar, where the name is pencilled in as the
 * room downloads. Once the room is ready the sheet turns see-through and the scene draws itself on the same
 * paper (see `drawing` in scene/style/lab.tsx). Any click or key skips ahead.
 */
export function Entrance({ phase, onSkip }: { phase: EntrancePhase; onSkip: () => void }) {
  const { progress, active } = useProgress();
  const set = useStore((s) => s.set);
  const touch = useStore((s) => s.touch);
  const ready = phase !== "loading";
  const pct = ready ? 100 : active ? Math.round(progress) : Math.min(95, Math.max(5, Math.round(progress)));
  return (
    <div className={`entrance ${phase}`} aria-hidden={phase === "done"} onPointerDown={phase === "drawing" ? onSkip : undefined}>
      <svg className="pegs" viewBox="0 0 420 30" aria-hidden>
        <rect x="6" y="9" width="58" height="12" rx="6" />
        <circle cx="210" cy="15" r="11" />
        <rect x="356" y="9" width="58" height="12" rx="6" />
      </svg>
      <div className="entrance-title">
        <p className="entrance-name" style={{ "--drawn": `${pct}%` } as React.CSSProperties}>
          <span className="ghost" aria-hidden>
            Abhi Ashar
          </span>
          <span className="pencilled">Abhi Ashar</span>
          <svg className="pencil" viewBox="0 0 64 64" aria-hidden>
            <path d="M4 60 9 44 20 55Z" fill="#e9c9a0" />
            <path d="M4 60 6 53.5 10.5 58Z" fill="#3d3940" />
            <path d="M9 44 46 7 57 18 20 55Z" fill="#c4603f" />
            <path d="M12.7 47.7 49.7 10.7 53.3 14.3 16.3 51.3Z" fill="#d98058" />
            <path d="M46 7 50 3Q53 0 56 3L61 8Q64 11 61 14L57 18Z" fill="#d9a7a0" />
          </svg>
        </p>
        <p className="entrance-note" role="progressbar" aria-label="Loading the room" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          Sketching the room · {pct}%
        </p>
        <button className="entrance-text" tabIndex={ready ? -1 : 0} onClick={() => set({ textMode: true })}>
          Read the text version instead
        </button>
      </div>
      <p className="entrance-skip" aria-hidden>
        {touch ? "Tap" : "Click"} to skip
      </p>
    </div>
  );
}
