"use client";

import { PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import { HOME_CAMERA } from "@/lib/sections";
import { useStore } from "@/lib/store";
import { STILL } from "@/lib/style";
import { CameraRig } from "./CameraRig";
import { Desk } from "./Desk";
import { Effects } from "./Effects";
import { CelShading } from "./style/CelShading";
import { LabelProjector } from "./Hotspot";
import { Lamp } from "./Lamp";
import { Lights } from "./Lights";
import { Monitor } from "./Monitor";
import { Character } from "./Character";
import { SleepingCat } from "./SleepingCat";
import { DeskNotes, NotesPile } from "./NotesPile";
import { Outdoors } from "./Outdoors";
import { Props } from "./Props";
import { Room } from "./Room";
import { WallDecor } from "./Wall";
import { WeatherClock } from "./WeatherClock";

/** Flags the scene as ready once a few frames have rendered (shaders compiled, textures uploaded). */
function ReadySignal() {
  const frames = useRef(0);
  useFrame(() => {
    if (++frames.current === 3) useStore.getState().set({ sceneReady: true });
  });
  return null;
}

export default function Scene() {
  const quality = useStore((s) => s.quality);
  const introDone = useStore((s) => s.introDone);
  const resting = useStore((s) => s.resting);
  return (
    <Canvas
      className="scene-canvas"
      shadows
      frameloop={resting ? "never" : "always"}
      flat
      dpr={quality === "high" ? [1, 1.75] : [1, 1.2]}
      gl={{ antialias: false, powerPreference: "high-performance", stencil: false }}
      camera={{ fov: 40, near: 0.03, far: 30, position: HOME_CAMERA.position }}
      onPointerMissed={() => {
        const { section, go } = useStore.getState();
        if (section) go(null);
      }}
    >
      {/* Only judge frame rate once the entrance is over; startup work would read as a slow device. */}
      {introDone && !STILL && <PerformanceMonitor onDecline={() => useStore.getState().set({ quality: "low" })} />}
      <Suspense fallback={null}>
        <Room />
        <SleepingCat />
        <Desk />
        <Monitor />
        <Lamp />
        <Props />
        <WallDecor />
        <WeatherClock />
        <Outdoors />
        <NotesPile />
        <DeskNotes />
        <Character />
        <Lights />
        <CameraRig />
        <LabelProjector />
        <CelShading />
        <Effects />
        <ReadySignal />
      </Suspense>
    </Canvas>
  );
}
