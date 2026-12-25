"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { CATCH, lamp as light, starting, SWITCH } from "@/lib/lamp";
import { playClick } from "@/lib/sound";
import { useStore } from "@/lib/store";
import { DESK } from "./Desk";
import { Cable } from "./helpers";
import { Hotspot } from "./Hotspot";
import { LAMP_GLASS } from "./style/CelShading";

type V3 = [number, number, number];

// A glass globe on a slim stem: it glows all round, like the light it gives.
const FOOT: V3 = [-0.62, DESK.top, -0.42];
const GLOBE = 0.105; // radius
const BULB: V3 = [FOOT[0], DESK.top + 0.53, FOOT[2]];
/** Most of the light, and the only part casting shadows, heads for the desk and the room (one shadow map, not six). */
const TOWARD: V3 = [BULB[0] + 0.75, BULB[1] - 0.6, BULB[2] + 0.72];
const METAL = { color: "#c4603f", roughness: 0.5, metalness: 0.1 } as const; // terracotta

/** Lit glass: near white where the bulb shines through, amber toward the edge. Lies over the unlit globe. */
const LIT_GLASS = {
  uniforms: { level: { value: 0 } },
  vertexShader: `varying vec3 vN; varying vec3 vV;
void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
  fragmentShader: `uniform float level; varying vec3 vN; varying vec3 vV;
void main() { float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
  vec3 c = mix(vec3(1.0, 0.60, 0.24), vec3(1.0, 0.80, 0.47), smoothstep(0.0, 0.5, f));
  c = mix(c, vec3(1.0, 0.95, 0.80), smoothstep(0.4, 0.95, f));
  gl_FragColor = vec4(c, clamp(level, 0.0, 1.0)); }`,
};

export function Lamp() {
  const lampOn = useStore((s) => s.lampOn);
  const spot = useRef<THREE.SpotLight>(null);
  const glow = useRef<THREE.PointLight>(null);
  const glass = useRef<THREE.ShaderMaterial>(null);
  const level = useRef(0);
  const start = useRef({ at: -10, how: SWITCH });

  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(...TOWARD);
    return o;
  }, []);

  useEffect(() => {
    if (!lampOn) return;
    start.current = { at: performance.now() / 1000, how: light.reluctant ? CATCH : SWITCH };
    light.reluctant = false;
  }, [lampOn]);

  useFrame((_, dt) => {
    const { at, how } = start.current;
    const t = performance.now() / 1000 - at;
    const goal = lampOn ? starting(how, t) : 0;
    const reduced = useStore.getState().reducedMotion;
    level.current = lampOn && t < how.seconds && !reduced ? goal : level.current + (goal - level.current) * (1 - Math.exp(-14 * dt));
    if (reduced) level.current = lampOn ? 1 : 0;
    const l = (light.level = level.current);
    if (spot.current) spot.current.intensity = 7.5 * l;
    if (glow.current) glow.current.intensity = 0.65 * l;
    if (glass.current) glass.current.uniforms.level.value = l ** 0.4; // even a dim bulb outshines the room
  });

  const toggle = () => {
    playClick();
    useStore.getState().toggleLamp();
  };

  const stem = BULB[1] - GLOBE - FOOT[1];
  return (
    <Hotspot id="lamp" labelPosition={[BULB[0], BULB[1] + GLOBE + 0.04, BULB[2]]} onActivate={toggle} lift={0}>
      <group position={FOOT}>
        <mesh position={[0, 0.011, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.062, 0.068, 0.022, 48]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
        <mesh position={[0, stem / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.008, 0.008, stem, 20]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
        {/* the cup that holds the glass */}
        <mesh position={[0, stem + 0.004, 0]} castShadow>
          <cylinderGeometry args={[0.046, 0.022, 0.034, 40]} />
          <meshStandardMaterial {...METAL} />
        </mesh>
      </group>
      <mesh position={BULB}>
        <sphereGeometry args={[GLOBE, 48, 32]} />
        <meshStandardMaterial name={LAMP_GLASS} color="#e6dac4" roughness={0.6} />
      </mesh>
      <mesh position={BULB} scale={1.004}>
        <sphereGeometry args={[GLOBE, 48, 32]} />
        <shaderMaterial ref={glass} args={[LIT_GLASS]} transparent depthWrite={false} />
      </mesh>
      <primitive object={target} />
      <spotLight
        ref={spot}
        position={BULB}
        target={target}
        angle={0.95}
        penumbra={1}
        decay={2}
        distance={0}
        color="#ffcf9a"
        intensity={0}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.01}
        shadow-camera-near={0.03}
        shadow-camera-far={4}
      />
      <pointLight ref={glow} position={BULB} color="#ffcf9a" intensity={0} decay={2} distance={0} />
      <Cable
        points={[
          [FOOT[0], DESK.top + 0.008, FOOT[2] - 0.06],
          [FOOT[0] - 0.01, DESK.top + 0.006, DESK.z - DESK.depth / 2 + 0.01],
          [FOOT[0] - 0.02, DESK.top - 0.12, -0.545],
          [FOOT[0] - 0.06, 0.3, -0.545],
          [FOOT[0] - 0.08, 0.02, -0.54],
        ]}
      />
    </Hotspot>
  );
}
