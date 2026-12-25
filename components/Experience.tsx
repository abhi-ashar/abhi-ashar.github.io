"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { StageEvent } from "@/lib/entrance/stage";
import { lamp } from "@/lib/lamp";
import { BY_HAND, finishIntro, LAMP_AFTER, LIVE_LAMP_AT, LIVE_SECONDS, MENU_AFTER, quickVisit, startLiveIntro, wakeRoom } from "@/lib/intro";
import { SECTIONS, sectionFromPath } from "@/lib/sections";
import { playClick, playWhoosh } from "@/lib/sound";
import { useStore } from "@/lib/store";
import { applyWeatherOverride, fetchWeather, type Weather } from "@/lib/weather";
import { CommandPalette } from "./ui/CommandPalette";
import { Entrance } from "./ui/Entrance";
import { Labels } from "./ui/Labels";
import { LofiPlayer } from "./LofiPlayer";
import { Nav } from "./ui/Nav";
import { Panel } from "./ui/Panel";
import { PencilEntrance } from "./ui/PencilEntrance";
import { TextVersion } from "./ui/TextVersion";

const loadScene = () => import("./scene/Scene");
// Fetch the 3D code as soon as this module runs, rather than waiting for the first render.
if (typeof window !== "undefined") void loadScene();
const Scene = dynamic(loadScene, { ssr: false });
const NAV = SECTIONS.filter((s) => s.inNav);

const noChange = () => () => {};

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export function Experience() {
  const pathname = usePathname();
  const router = useRouter();
  const section = sectionFromPath(pathname)?.id ?? null;

  const set = useStore((s) => s.set);
  const textMode = useStore((s) => s.textMode);
  const sceneReady = useStore((s) => s.sceneReady);
  const introDone = useStore((s) => s.introDone);
  const [drawing, setDrawing] = useState(false);
  const [lifted, setLifted] = useState(false); // the paper is off the room
  const byHand = useSyncExternalStore(noChange, () => BY_HAND, () => true);
  const phase = introDone || lifted ? "done" : drawing || (!byHand && sceneReady) ? "drawing" : "loading";
  const lampOn = useStore((s) => s.lampOn);
  const soundOn = useStore((s) => s.soundOn);
  const touch = useStore((s) => s.touch);
  const previewing = useStore((s) => s.preview.condition !== null || s.preview.hour !== null);

  // Navigation lives in the URL so every section has a shareable link.
  useEffect(() => {
    set({ go: (id) => router.push(id ? `/${id}` : "/", { scroll: false }) });
  }, [router, set]);

  const prev = useRef(section);
  useEffect(() => {
    set({ section });
    if (prev.current !== section) {
      playWhoosh();
      prev.current = section;
    }
  }, [section, set]);

  // Opening the resume prints a page.
  useEffect(() => {
    if (section === "resume" && introDone) set({ printJob: useStore.getState().printJob + 1 });
  }, [section, introDone, set]);

  // Live Palo Alto weather drives the window, the room light and the wall display.
  useEffect(() => {
    const REFRESH = 10 * 60_000;
    let alive = true;
    let loading = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A reading from the last hour shows straight away while a fresh one loads.
    let loadedAt = 0;
    try {
      const cached = JSON.parse(read("desk:weather") ?? "null") as { at: number; weather: Weather } | null;
      if (cached && Date.now() - cached.at < 60 * 60_000) {
        loadedAt = cached.at;
        set({ weather: applyWeatherOverride(cached.weather) });
      }
    } catch {}
    const load = async () => {
      if (loading) return;
      loading = true;
      clearTimeout(timer);
      const weather = await fetchWeather();
      loading = false;
      if (!alive) return;
      if (weather) {
        failures = 0;
        loadedAt = Date.now();
        set({ weather: applyWeatherOverride(weather) });
        write("desk:weather", JSON.stringify({ at: loadedAt, weather }));
      }
      // A failed lookup keeps the last reading and retries soon (15s, 30s, 1 min… up to 5 min).
      timer = setTimeout(load, weather ? REFRESH : Math.min(15_000 * 2 ** failures++, 5 * 60_000));
    };
    // Phones pause timers in background tabs, so coming back to the page refreshes stale weather.
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - loadedAt > REFRESH) load();
    };
    load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [set]);

  // Detect device capabilities and restore preferences.
  useEffect(() => {
    const c = document.createElement("canvas");
    const webgl = !!(c.getContext("webgl2") || c.getContext("webgl"));
    set({
      webgl,
      textMode: !webgl,
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      touch: matchMedia("(pointer: coarse)").matches,
      soundOn: read("desk:sound") !== "off",
      introDone: !webgl,
      lampOn: !webgl,
    });
  }, [set]);

  // The entrance: once the room has loaded it is drawn, then painted in the dark, then its lamp flickers on
  // (every visit starts with it on). Links straight to a section get a quick version.
  const endIntro = useCallback(() => {
    if (!useStore.getState().sceneReady || useStore.getState().introDone) return;
    finishIntro();
    set({ lampOn: true, introDone: true, labelHint: true, resting: false });
  }, [set]);
  useEffect(() => {
    if (!sceneReady || useStore.getState().introDone) return;
    if (useStore.getState().reducedMotion) {
      endIntro();
      return;
    }
    const quick = quickVisit();
    window.addEventListener("keydown", endIntro);
    let timers: ReturnType<typeof setTimeout>[] = [];
    if (BY_HAND) {
      // <PencilEntrance> says when each step happens (onStage, below). If it ever got stuck, show the room.
      let patience = 25;
      const check = setInterval(() => document.hidden || --patience > 0 || endIntro(), 1000);
      timers = [check];
    } else {
      const seconds = LIVE_SECONDS[quick ? "quick" : "full"];
      startLiveIntro(seconds);
      timers = [setTimeout(() => set({ lampOn: true }), seconds * LIVE_LAMP_AT * 1000), setTimeout(endIntro, seconds * 1000)];
    }
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("keydown", endIntro);
    };
  }, [sceneReady, set, endIntro]);
  const onStage = useCallback(
    (event: StageEvent) => {
      if (event === "drawing") setDrawing(true);
      else if (event === "wake") {
        wakeRoom();
        set({ resting: false });
      } else if (event === "done") setLifted(true);
    },
    [set],
  );
  useEffect(() => {
    if (!lifted || introDone) return;
    const timers = [
      setTimeout(() => {
        lamp.reluctant = true;
        set({ lampOn: true });
      }, LAMP_AFTER),
      setTimeout(endIntro, MENU_AFTER),
    ];
    return () => timers.forEach(clearTimeout);
  }, [lifted, introDone, set, endIntro]);
  useEffect(() => {
    if (!introDone) return;
    const t = setTimeout(() => set({ labelHint: false }), 3500);
    return () => clearTimeout(t);
  }, [introDone, set]);

  // The lamp *is* the theme switch.
  useEffect(() => {
    document.documentElement.dataset.theme = lampOn ? "light" : "dark";
  }, [lampOn]);
  useEffect(() => write("desk:sound", soundOn ? "on" : "off"), [soundOn]);

  // Keyboard: ⌘K palette, Esc back, ←/→ between sections, L for the lamp.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        s.set({ paletteOpen: !s.paletteOpen });
        return;
      }
      if (s.paletteOpen || s.textMode) return;
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "Escape" && s.section) s.go(null);
      else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && s.section) {
        const i = NAV.findIndex((n) => n.id === s.section);
        const next = NAV[(i + (e.key === "ArrowRight" ? 1 : -1) + NAV.length) % NAV.length];
        s.go(next.id);
      } else if (e.key.toLowerCase() === "l" && !e.metaKey && !e.ctrlKey) {
        playClick();
        s.toggleLamp();
      } else if (e.key.toLowerCase() === "m" && !e.metaKey && !e.ctrlKey) {
        s.toggleMusic();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (textMode) {
    return (
      <>
        <TextVersion />
        <CommandPalette />
      </>
    );
  }

  return (
    <div className={`experience${section ? " has-panel" : ""}`} data-intro={introDone ? undefined : "on"}>
      <div className="stage" aria-hidden>
        <Scene />
      </div>
      <Labels />
      {byHand ? <PencilEntrance phase={phase} onSkip={endIntro} onStage={onStage} /> : <Entrance phase={phase} onSkip={endIntro} />}
      <Nav section={section} />
      <p className={`hint${introDone && !section ? " show" : ""}`}>
        {touch ? "Tap anything on the desk, or open the menu" : "Click anything on the desk · press ⌘K to jump anywhere"}
      </p>
      <Panel section={section} />
      {previewing && section !== "weather" && (
        <button className="preview-chip" onClick={() => set({ preview: { condition: null, hour: null } })}>
          <span className="dot" aria-hidden /> Previewing the sky · <strong>Back to live</strong>
        </button>
      )}
      <LofiPlayer />
      <CommandPalette />
      {/* Screen-reader & no-JS friendly link list (visually hidden) */}
      <nav className="sr-only" aria-label="All sections">
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a href={`/${s.id}`}>{s.label}</a>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
