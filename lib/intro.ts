// The entrance: the room is pencilled in, painted, and then its lamp clicks on. This is the shared clock
// for it, read every frame by the lofi shader (style/lab.tsx) and the camera, and started by <Experience>.

/** Seconds for a first visit, and for someone who has seen it before (or followed a link to a section). */
export const INTRO_SECONDS = { full: 3.2, short: 1.1 };
/** How far through the drawing the lamp clicks on (the paint has just reached the last corner). */
export const LAMP_AT = 0.86;

const clock = { startedAt: 0, seconds: 0 };

const param = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("intro");
/** `?intro=full` always plays the whole entrance, even for someone who has seen it. */
export const REPLAY = param === "full";
/** `?intro=0.4` freezes the drawing part-way, for checking a single moment. */
const frozen = (() => {
  const v = param;
  return v === null || v === "" || Number.isNaN(Number(v)) ? null : Number(v);
})();

export function startIntro(seconds: number) {
  clock.startedAt = performance.now();
  clock.seconds = seconds;
}

export function finishIntro() {
  clock.startedAt = 1;
  clock.seconds = 0;
}

/** 0 = blank paper, 1 = finished room. */
export function introProgress() {
  if (frozen !== null) return frozen;
  if (!clock.startedAt) return 0;
  if (!clock.seconds) return 1;
  return Math.min(1, (performance.now() - clock.startedAt) / (clock.seconds * 1000));
}
