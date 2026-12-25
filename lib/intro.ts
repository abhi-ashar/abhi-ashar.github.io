// The entrance: the room is pencilled in, painted, and then its lamp clicks on. This is the shared clock
// for it, read every frame by the lofi shader (style/lab.tsx), the camera and the pencil on the page, and
// started by <Experience>.

const params = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
const param = params?.get("intro") ?? null;
/** `?intro=full` always plays the whole entrance, even for someone who has seen it. */
export const REPLAY = param === "full";
/** `?entrance=spread` shows the earlier idea, where the sketch spreads out from the desk by itself. */
export const SPREAD = params?.get("entrance") === "spread";
/** `?intro=0.4` freezes the drawing part-way, for checking a single moment. */
const frozen = param === null || param === "" || Number.isNaN(Number(param)) ? null : Number(param);

/**
 * How the drawing is timed, as fractions of the whole. `pencil`: a pencil traces the room line by line.
 * `spread`: the lines spread out from the desk. `quick`: the same, for someone who has seen the entrance
 * before or followed a link to a section.
 */
const KINDS = {
  pencil: { seconds: 4.8, pen: [0.07, 0.66], paint: [0.67, 0.92], lamp: 0.93 },
  spread: { seconds: 3.2, pen: [0, 0.44], paint: [0.36, 0.86], lamp: 0.86 },
  quick: { seconds: 1.1, pen: [0, 0.44], paint: [0.36, 0.86], lamp: 0.86 },
} as const;
export type IntroKind = keyof typeof KINDS;

const clock = { startedAt: 0, seconds: 0, kind: "spread" as IntroKind };

let quick: boolean | null = null;
/** Has this visitor seen the entrance, or come for one section? Decided once, on the first call. */
export function quickVisit() {
  if (quick === null) {
    let seen = false;
    try {
      seen = !!localStorage.getItem("desk:visited");
    } catch {}
    quick = !REPLAY && (seen || window.location.pathname.replace(/\/+$/, "") !== "");
  }
  return quick;
}

/** Picks the version to play. Returns how long it lasts and when the lamp clicks on, in seconds. */
export function chooseIntro(kind: IntroKind) {
  clock.kind = kind;
  const { seconds, lamp } = KINDS[kind];
  return { seconds, lampAt: seconds * lamp };
}
export const introKind = () => clock.kind;

export function startIntro() {
  clock.startedAt = performance.now();
  clock.seconds = KINDS[clock.kind].seconds;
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

const part = (p: number, [from, to]: readonly [number, number]) => (p - from) / (to - from);
/** How much is drawn and how much is painted. Below 0 = not begun, above 1 = finished. */
export function introStage(p = introProgress()) {
  const k = KINDS[clock.kind];
  return { pen: part(p, k.pen), paint: part(p, k.paint) };
}

/** Abhi sits still for the drawing, and comes to life as the paint reaches him. */
export function holdingStill() {
  const p = introProgress();
  return p < 1 && introStage(p).paint < 0.35;
}

/** Resolved by the page once the name has been written, so the room never starts before it is finished. */
let nameWritten = () => {};
export const whenNameWritten = new Promise<void>((resolve) => (nameWritten = resolve));
export const markNameWritten = () => nameWritten();
