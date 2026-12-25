// How the desk lamp comes on. Everything it lights (the bulb, the bounce around the room, the lantern that
// dims beside it) follows `lamp.level`, so the whole room flickers together.

export const lamp = {
  /** 0 = off, 1 = on. Set every frame by <Lamp>. */
  level: 0,
  /** Set before switching on to have the bulb struggle to catch, as it does at the end of the entrance. */
  reluctant: false,
};

type Start = { steps: [at: number, level: number][]; seconds: number };
/** The everyday switch: a quick stutter. */
export const SWITCH: Start = { steps: [[0, 0], [0.075, 0.9], [0.15, 0.15], [0.225, 1], [0.3, 0.4], [0.375, 1]], seconds: 0.45 };
/** In the dark room: a glimmer, nothing, a stronger try, then it catches. (Never more than three flashes a second.) */
export const CATCH: Start = {
  steps: [[0, 0.3], [0.07, 0.06], [0.13, 0.16], [0.2, 0], [0.56, 0.75], [0.63, 0.25], [0.7, 0.5], [0.78, 0.04], [1.06, 0.9], [1.13, 0.55], [1.2, 0.85]],
  seconds: 1.3,
};

/** Brightness `t` seconds after switching on. */
export function starting({ steps, seconds }: Start, t: number) {
  if (t >= seconds) return 1;
  let level = 0;
  for (const [at, value] of steps) if (t >= at) level = value;
  return level;
}
