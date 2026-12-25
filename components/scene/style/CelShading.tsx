"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { STYLE } from "@/lib/style";

/** Four soft light bands, like cel-shaded anime backgrounds (shadows stay fairly bright). */
function useGradient() {
  return useMemo(() => {
    // Lofi: a single hard shadow, like a painted animation cel.
    const bands = STYLE === "lofi" ? [122, 122, 122, 122, 122, 255, 255, 255] : [150, 196, 232, 255];
    const t = new THREE.DataTexture(new Uint8Array(bands), bands.length, 1, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }, []);
}

/**
 * Toon bands keep surfaces that face away from a light softly lit by it, so a spot light's cast shadow
 * would print onto their far side (the lamp drew the body's silhouette on the back of the chair). A surface
 * turned away from the lamp is already in its own shade, so the lamp's cast shadow skips it.
 */
const LIGHTS_FRAGMENT = THREE.ShaderChunk.lights_fragment_begin.replace(
  /getShadow\( spotShadowMap\[ i \][^;]*?\) :/,
  (call) => `max( ${call.slice(0, -2)}, 1.0 - smoothstep( -0.15, 0.0, dot( geometryNormal, directLight.direction ) ) ) :`,
);

/**
 * Lofi: cast shadows get a crisp cel edge too. The lamp and lantern are so close to the walls that their angle
 * changes across one flat surface, and a hard light/shade step would ring them with a perfect circle; so
 * their light falls off smoothly, and only the far-away sun shades in hard bands.
 */
const NEAR_LIGHT = "reflectedLight.directDiffuse += mix( 0.3, 1.0, smoothstep( -0.4, 1.0, dot( geometryNormal, directLight.direction ) ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );";
const CEL_LIGHTS = (() => {
  const crisp = LIGHTS_FRAGMENT.replace(
    /directLight\.color \*= (\( directLight\.visible && receiveShadow \)[^;]*);/g,
    "directLight.color *= smoothstep( 0.42, 0.58, float( $1 ) );",
  );
  // three lists point lights, then spot lights, then the sun: soften everything before the sun.
  const sun = crisp.indexOf("NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )");
  return crisp.slice(0, sun).replace(/RE_Direct\( directLight[^;]*;/g, NEAR_LIGHT) + crisp.slice(sun);
})();

/** The lamp's globe has the lamp inside it: only the sun and sky light its surface (Lamp.tsx draws its glow). */
export const LAMP_GLASS = "lamp glass";
const outsideLightOnly = (chunk: string) => chunk.replace(/\( NUM_(POINT|SPOT)_LIGHTS > 0 \)/g, "( 0 > 0 )");

/** Lofi: broad, uneven brush strokes on everything that stands still. */
const brushed = (shader: { vertexShader: string; fragmentShader: string }) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vBrush;")
    .replace("#include <project_vertex>", "vBrush = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#include <project_vertex>");
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
varying vec3 vBrush;
float bh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float bn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
{ float b = bn(vBrush * vec3(3.0, 7.0, 3.0)) * 0.55 + bn(vBrush * vec3(11.0, 38.0, 11.0)) * 0.45;
  diffuseColor.rgb *= 0.9 + 0.2 * b; }`,
    );
};

/**
 * Gives every lit (PBR) material in the scene a cel-shaded toon twin. Photo textures are sampled at a
 * softer mip level so they read as painted, while drawn textures (screens, cards, notes) stay crisp.
 * Components keep animating their original materials (lamp glow, screens, lantern); those changes are
 * mirrored onto the toon twins every frame.
 */
export function CelShading() {
  const scene = useThree((s) => s.scene);
  const gradientMap = useGradient();
  const twins = useRef(new Map<THREE.MeshStandardMaterial, THREE.MeshToonMaterial>());
  const sinceScan = useRef(1);

  const twin = (m: THREE.MeshStandardMaterial) => {
    const known = twins.current.get(m);
    if (known) return known;
    {
      const toon = new THREE.MeshToonMaterial({
        name: m.name,
        color: m.color,
        map: m.map,
        alphaMap: m.alphaMap,
        emissive: m.emissive,
        emissiveMap: m.emissiveMap,
        emissiveIntensity: m.emissiveIntensity,
        transparent: m.transparent,
        opacity: m.opacity,
        alphaTest: m.alphaTest,
        side: m.side,
        depthWrite: m.depthWrite,
        gradientMap,
      });
      const painted = !!m.map && !(m.map as THREE.CanvasTexture).isCanvasTexture;
      const drawn = (!!m.map && !painted) || !!m.emissiveMap;
      const glass = m.name === LAMP_GLASS;
      toon.onBeforeCompile = (shader) => {
        const lights = STYLE === "lofi" ? CEL_LIGHTS : LIGHTS_FRAGMENT;
        shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_begin>", glass ? outsideLightOnly(lights) : lights);
        if (STYLE === "lofi" && !drawn) brushed(shader);
        // Flat paint never blows out to white next to a light.
        if (STYLE === "lofi")
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            "outgoingLight = min(outgoingLight, diffuseColor.rgb * 1.12 + totalEmissiveRadiance);\n#include <opaque_fragment>",
          );
        if (painted) {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <map_fragment>",
            `#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D( map, vMapUv, ${STYLE === "lofi" ? "3.6" : "1.8"} );\n  diffuseColor *= sampledDiffuseColor;\n#endif`,
          );
        }
      };
      toon.customProgramCacheKey = () => (glass ? LAMP_GLASS : painted ? "painted-map" : drawn ? "drawn" : "toon");
      twins.current.set(m, toon);
      return toon;
    }
  };

  const convert = () => {
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const swap = (m: THREE.Material) =>
        (m as THREE.MeshStandardMaterial).isMeshStandardMaterial ? twin(m as THREE.MeshStandardMaterial) : m;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
  };

  useFrame((_, dt) => {
    // New meshes (or React re-attaching a material) get converted too.
    if ((sinceScan.current += dt) > 0.5) {
      sinceScan.current = 0;
      convert();
    }
    for (const [original, toon] of twins.current) {
      // Lofi: glowing things keep their own colour instead of going white.
      toon.emissiveIntensity = original.emissiveIntensity * (STYLE === "lofi" && !original.emissiveMap ? 0.4 : 1);
      toon.opacity = original.opacity;
      toon.visible = original.visible;
      if (toon.map !== original.map) {
        toon.map = original.map;
        toon.needsUpdate = true;
      }
    }
  });

  return null;
}
