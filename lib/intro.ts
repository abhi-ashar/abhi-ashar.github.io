// Which entrance to play, and what the 3D room should do meanwhile.
//
// Normally a pencil draws the room (lib/entrance): the scene is photographed once behind the paper, rests
// while the entrance plays, and takes over at the end. The other art styles and `?entrance=spread` use the
// earlier version, where the room's own shader (scene/style/lab.tsx) draws it live, timed by the clock here.

import { STYLE } from "./style";

const params = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
const param = params?.get("intro") ?? null;
/** `?intro=full` plays the whole entrance on any page. */
const REPLAY = param === "full";
/** Drawn by the pencil (or `?entrance=spread`: the earlier idea, where the sketch spreads out by itself). */
export const BY_HAND = STYLE === "lofi" && params?.get("entrance") !== "spread";
/** `?entrance=spread&intro=0.4` freezes the live version part-way, for checking a single moment. */
const frozen = BY_HAND || param === null || param === "" || Number.isNaN(Number(param)) ? null : Number(param);

/** Seconds for the live version, and when its lamp clicks on. */
export const LIVE_SECONDS = { full: 3.2, quick: 1.1 };
export const LIVE_LAMP_AT = 0.86;
/** Milliseconds after the paper starts to lift: a moment in the dark room, then the lamp flickers on, then the menu. */
export const LAMP_AFTER = 950;
export const MENU_AFTER = LAMP_AFTER + 1300;

const clock = { startedAt: 0, seconds: 0 };
let awake = false;

let quick: boolean | null = null;
/** Did this visitor come for one section (a link like /projects)? Everyone else gets the whole entrance, every time.
 *  Decided once, on the first call. */
export function quickVisit() {
  quick ??= !REPLAY && window.location.pathname.replace(/\/+$/, "") !== "";
  return quick;
}

export function startLiveIntro(seconds: number) {
  clock.startedAt = performance.now();
  clock.seconds = seconds;
}

/** The painting is finished, so the person in it may start to move. */
export function wakeRoom() {
  awake = true;
}

export function finishIntro() {
  awake = true;
  clock.startedAt = 1;
  clock.seconds = 0;
}

/** 0 = not begun, 1 = finished room. (While the pencil is at work this stays 0.) */
export function introProgress() {
  if (frozen !== null) return frozen;
  if (!clock.startedAt) return 0;
  if (!clock.seconds) return 1;
  return Math.min(1, (performance.now() - clock.startedAt) / (clock.seconds * 1000));
}

/** The person at the desk sits still for the drawing, and comes to life once painted. */
export const holdingStill = () => !awake && introProgress() < (BY_HAND ? 1 : 0.55);

/** The two pictures the entrance works from: the room's lines, and the room in colour. */
export type RoomPictures = { lines: ImageBitmap; painted: ImageBitmap };
let deliver: (pictures: RoomPictures) => void = () => {};
export const whenPictured = new Promise<RoomPictures>((resolve) => (deliver = resolve));
export const deliverPictures = (pictures: RoomPictures) => deliver(pictures);
