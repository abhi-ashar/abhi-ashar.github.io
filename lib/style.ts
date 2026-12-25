// The site is drawn in the lofi style. `?style=watercolor`, `pixel`, `riso` or `classic` shows the same room
// in another art style, for comparing looks.

export const STYLES = ["lofi", "watercolor", "riso", "pixel"] as const;
export type Style = (typeof STYLES)[number];

/** The art style in use, or null for the earlier glowing anime look ("classic"). */
export const STYLE: Style | null = (() => {
  if (typeof window === "undefined") return "lofi";
  const q = new URLSearchParams(window.location.search).get("style");
  if (q === "classic") return null;
  return STYLES.find((s) => s === q) ?? "lofi";
})();

/** `&still` keeps full quality however slow the machine is (for screenshots). */
export const STILL = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("still");
