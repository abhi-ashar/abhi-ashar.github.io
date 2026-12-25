"use client";

import { Bloom, EffectComposer, EffectComposerContext, ToneMapping } from "@react-three/postprocessing";
import { Effect, EffectAttribute, EffectPass, ToneMappingMode } from "postprocessing";
import { useFrame, useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { introKind, introProgress, introStage } from "@/lib/intro";
import { getSketch, setSketch, TRACE_SIZE, traceSketch, tracing } from "@/lib/sketch";
import { liveSky, skyState } from "@/lib/sky";
import { useStore } from "@/lib/store";
import type { Style } from "@/lib/style";
import { Ink, PaintGrade, useNoInkLayer } from "./ink";

const common = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 enc(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)); } // work in display space…
vec3 dec(vec3 c) { return pow(clamp(c, 0.0, 1.0), vec3(2.2)); }       // …and hand linear back
vec3 at(vec2 uv) { return enc(texture2D(inputBuffer, clamp(uv, 0.001, 0.999)).rgb); }
float px() { return max(1.0, resolution.y / 900.0); } // one "design" pixel, whatever the screen density
`;

/** Lines where depth jumps, the surface turns, or the picture itself changes (posters, book titles). */
const lines = /* glsl */ `
uniform sampler2D tNormal;
float vd(vec2 uv) { return -getViewZ(readDepth(uv)); }
vec3 nr(vec2 uv) { return normalize(texture2D(tNormal, uv).xyz * 2.0 - 1.0); }
float shapeLine(vec2 uv, float w) {
  vec2 o = texelSize * w;
  float dc = vd(uv);
  float de = abs(vd(uv - vec2(o.x, 0)) + vd(uv + vec2(o.x, 0)) + vd(uv + vec2(0, o.y)) + vd(uv - vec2(0, o.y)) - 4.0 * dc) / max(dc, 0.001);
  vec3 n = nr(uv);
  float cr = max(max(1.0 - dot(n, nr(uv - vec2(o.x, 0))), 1.0 - dot(n, nr(uv + vec2(o.x, 0)))), max(1.0 - dot(n, nr(uv + vec2(0, o.y))), 1.0 - dot(n, nr(uv - vec2(0, o.y)))));
  return max(smoothstep(0.012, 0.05, de), smoothstep(0.2, 0.6, cr));
}
float toneLine(vec2 uv, float w) {
  vec2 o = texelSize * w;
  float gx = lum(at(uv + vec2(o.x, 0))) - lum(at(uv - vec2(o.x, 0)));
  float gy = lum(at(uv + vec2(0, o.y))) - lum(at(uv - vec2(0, o.y)));
  return smoothstep(0.1, 0.35, length(vec2(gx, gy)));
}
`;

const FRAG: Record<Style, string> = {
  // 90s cel animation: flat colour, thin dark lines, hazy daylight and a muted teal / brick / cream palette.
  // One pass does everything (tone mapping included) without re-reading the picture, so it costs very little.
  lofi: common + lines + /* glsl */ `
    uniform float uNight, uIntro, uPen, uPaint, uByHand, uTrace;
    uniform sampler2D tTimes; // when the pencil reaches each spot (lib/sketch.ts)

    // Khronos neutral tone mapping, done here because merged effects can't be ordered before this one.
    vec3 neutral(vec3 c) {
      float low = min(c.r, min(c.g, c.b));
      c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
      float peak = max(c.r, max(c.g, c.b));
      if (peak < 0.76) return c;
      float top = 1.0 - 0.0576 / (peak + 0.24 - 0.76);
      return mix(c * top / peak, vec3(top), 1.0 - 1.0 / (0.15 * (peak - top) + 1.0));
    }

    vec3 cel(vec3 c, vec2 uv, vec2 g, float p) {
      c = pow(c, vec3(mix(0.8, 0.89, uNight))); // airy and evenly lit by day, deeper after dark
      float far = smoothstep(5.2, 6.2, vd(uv)); // the view out of the window
      // Gouache pigments: light blues lean teal, purples lean plum-brown, woods lean brick rather than olive.
      float blue = max(0.0, c.b - max(c.r, c.g));
      float light = smoothstep(0.55, 0.85, c.b);
      c.g += blue * mix(-0.10, 0.42, light); c.b -= blue * mix(0.10, 0.38, light);
      float navy = smoothstep(0.03, 0.12, blue) * (1.0 - light);
      float purple = max(0.0, min(c.r, c.b) - c.g);
      c.b -= purple * 0.75 * (1.0 - navy); c.g += purple * 0.3 * (1.0 - navy);
      float olive = max(0.0, min(c.r, c.g) - c.b);
      c.g -= olive * 0.16 * step(c.g, c.r); c.b += olive * 0.08;
      float l = lum(c);
      c = mix(vec3(l), c, mix(0.98, 0.75, far));
      vec3 shade = mix(vec3(0.93, 1.02, 0.98), vec3(0.80, 0.85, 1.02), uNight); // night shadows go blue…
      vec3 lit = mix(vec3(1.03, 0.995, 0.92), vec3(1.10, 0.99, 0.80), uNight);  // …and lamplight goes amber
      c *= mix(mix(shade, vec3(0.94, 0.93, 1.08), navy), lit, smoothstep(0.15, 0.75, l));
      c = mix(c, mix(vec3(lum(c)), c, 0.85) * 0.84, navy); // a dark navy hoodie, not royal blue
      // no true black, no pure white
      c = mix(vec3(0.085, 0.075, 0.08), vec3(0.055, 0.052, 0.075), uNight) + c * vec3(0.87, 0.855, 0.82);
      c = mix(c, mix(c, vec3(0.66, 0.79, 0.77), 0.42), far * smoothstep(0.3, 0.6, l)); // daylight haze
      c = mix(c, vec3(0.16, 0.10, 0.11), shapeLine(uv, 0.85 * p) * mix(0.78, 0.25, far));
      return c + (vnoise(g * resolution.y / (1.3 * p)) - 0.5) * 0.022; // film grain
    }

    // The entrance: pencil on animation paper, drawn line by line behind the pencil (or, in the quick version,
    // spreading out from the desk), then painted from left to right.
    vec3 drawing(vec3 cell, vec3 raw, vec2 uv, vec2 g, float p) {
      const vec3 paper = vec3(0.957, 0.933, 0.882); // same as --paper in globals.css
      vec3 graphite = vec3(0.24, 0.22, 0.25);
      float spread = 0.72 * length((uv - vec2(0.47, 0.46)) * vec2(1.15, 1.0)) / 0.75 + 0.42 * (fbm(g * 3.5) - 0.2);
      float drawn = smoothstep(spread, spread + 0.10, uPen * 1.12);
      float shaded = drawn;
      if (uByHand > 0.5) {
        float t = texture2D(tTimes, uv).r * 255.0 / 240.0;
        drawn = smoothstep(t - 0.002, t + 0.006, uPen);
        shaded = smoothstep(t + 0.03, t + 0.10, uPen * 1.12); // shading follows the outline
      }
      float tooth = 0.45 + 0.55 * vnoise(g * resolution.y / (1.7 * p));
      vec2 w1 = (vec2(vnoise(g * 24.0), vnoise(g * 24.0 + 7.0)) - 0.5) * 0.0022;
      vec2 w2 = (vec2(vnoise(g * 9.0 + 3.0), vnoise(g * 9.0 + 19.0)) - 0.5) * 0.0075; // the rougher first try
      float pencil = max(shapeLine(uv + w1, 0.9 * p) * 0.92, shapeLine(uv + w2, 0.7 * p) * 0.34) * tooth;
      vec2 f = uv * resolution / p;
      float hatch = smoothstep(1.0, 0.2, abs(fract((f.x + f.y * 0.8 + vnoise(f / 30.0) * 4.0) / 6.5) - 0.5) * 6.5);
      hatch = hatch * (1.0 - smoothstep(0.10, 0.34, lum(raw))) * mix(0.34, 0.10, uNight) * tooth;
      vec3 sheet = mix(paper, graphite, max(pencil * drawn, hatch * shaded));
      // Broad, dry-edged brush strokes.
      float bristle = fbm(vec2(g.x * 2.2, g.y * 13.0)) * 0.24 + fbm(g * 2.4 + 5.0) * 0.22;
      float front = uPaint * 1.42 - (uv.x * 0.88 + (1.0 - uv.y) * 0.10 + bristle);
      float paint = smoothstep(0.0, 0.02, front);
      vec3 wet = cell * mix(0.86, 1.0, smoothstep(0.02, 0.16, front));
      return mix(sheet, wet, paint);
    }

    void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
      float p = px();
      if (uTrace > 0.5) { outputColor = vec4(vec3(shapeLine(uv, 1.1 * p)), 1.0); return; }
      vec2 g = uv * vec2(aspect, 1.0);
      vec3 raw = enc(neutral(inputColor.rgb));
      vec3 c = cel(raw, uv, g, p);
      if (uIntro < 1.0) c = drawing(c, raw, uv, g, p);
      outputColor = vec4(dec(c), 1.0);
    }`,

  watercolor: common + lines + /* glsl */ `
    // Each pixel takes the calmest of four neighbouring patches: flat washes with soft, brushy borders.
    vec3 wash(vec2 uv, float r) {
      vec3 best = vec3(0); float low = 1e9;
      for (int q = 0; q < 4; q++) {
        vec2 s = vec2(q == 0 || q == 2 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0);
        vec3 m = vec3(0), v = vec3(0);
        for (int i = 0; i < 5; i++) for (int j = 0; j < 5; j++) {
          vec3 c = at(uv + s * vec2(float(i), float(j)) * texelSize * r);
          m += c; v += c * c;
        }
        m /= 25.0; v = abs(v / 25.0 - m * m);
        float t = v.r + v.g + v.b;
        if (t < low) { low = t; best = m; }
      }
      return best;
    }
    void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
      float p = px();
      vec2 a = vec2(aspect, 1.0);
      vec2 g = uv * a;
      // hands wobble, water wanders
      vec2 w = (vec2(fbm(g * 9.0), fbm(g * 9.0 + 31.0)) - 0.47) * 0.009 + (vec2(vnoise(g * 70.0), vnoise(g * 70.0 + 9.0)) - 0.5) * 0.0022;
      vec3 c = mix(wash(uv + w / a, 1.1 * p), at(uv + w * 0.3 / a), 0.3);
      vec3 paper = vec3(0.985, 0.968, 0.93);
      // thin transparent pigment on white paper: lighter, clearer colour
      float l = lum(c);
      c = mix(vec3(l), c, 1.3);
      c = pow(clamp(c, 0.0, 1.0), vec3(0.7));
      vec3 pigment = clamp(paper - c * paper, 0.0, 1.0);
      pigment *= 0.62 + 0.75 * fbm(g * 5.0 + 3.0);               // uneven washes
      pigment *= 0.86 + 0.28 * vnoise(g * resolution.y / (2.2 * p)); // granulation in the paper's tooth
      // pigment pools along the edge of each wash
      vec2 o = texelSize * 5.0 * p;
      vec2 wu = uv + w / a;
      vec3 around = (at(wu + vec2(o.x, 0)) + at(wu - vec2(o.x, 0)) + at(wu + vec2(0, o.y)) + at(wu - vec2(0, o.y))) * 0.25;
      pigment *= 1.0 + 2.2 * clamp(lum(around) - lum(at(wu)), 0.0, 0.25);
      // the painting stops short of the paper's edge, unevenly
      vec2 e = min(uv, 1.0 - uv) * a;
      float edge = min(e.x, e.y) + (fbm(g * 4.0) - 0.5) * 0.05 + (fbm(g * 22.0) - 0.5) * 0.02;
      float mask = smoothstep(0.012, 0.018, edge);
      float rim = smoothstep(0.012, 0.024, edge) * (1.0 - smoothstep(0.024, 0.05, edge));
      pigment = pow(pigment, vec3(1.0 + 0.0 * rim)) * mask * (1.0 + 0.12 * rim);
      vec3 col = paper - pigment;
      // loose pencil under-drawing
      vec2 lw = uv + w * 0.35 / a;
      float pencil = shapeLine(lw, 1.0 * p) * (0.35 + 0.65 * vnoise(g * 120.0)) * smoothstep(-0.005, 0.02, edge);
      col = mix(col, vec3(0.27, 0.22, 0.25), pencil * 0.62);
      col *= 0.975 + 0.04 * vnoise(g * resolution.y / (3.0 * p) + 7.0);
      outputColor = vec4(dec(col), 1.0);
    }`,

  riso: common + lines + /* glsl */ `
    // One ink, printed as a dot screen at its own angle; the plates never line up perfectly.
    float plate(vec2 uv, float ang, float cell, vec2 slip, int ch) {
      vec2 f = (uv + slip * texelSize * px()) * resolution;
      float s = sin(ang), c = cos(ang);
      mat2 R = mat2(c, -s, s, c);
      vec2 q = R * f / cell;
      vec2 id = floor(q) + 0.5;
      vec3 col = at((transpose(R) * (id * cell)) / resolution);
      vec3 here = at(f / resolution);
      col = pow(mix(col, here, 0.6), vec3(0.72));
      float l = lum(col);
      col = clamp(mix(vec3(l), col, 1.55), 0.0, 1.0);
      float v = ch == 0 ? 1.0 - col.r : ch == 1 ? 1.0 - col.g : 1.0 - col.b;
      v = pow(smoothstep(0.08, 1.0, v), 1.45);
      float r = sqrt(v) * 0.76;
      float d = length(q - id);
      return smoothstep(r + 0.1, r - 0.1, d) * step(0.03, v);
    }
    void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
      float p = px();
      vec2 g = uv * vec2(aspect, 1.0);
      float cell = 3.6 * p;
      float blue = plate(uv, 1.309, cell, vec2(0.0), 0);
      float pink = plate(uv, 0.262, cell, vec2(1.8, -1.2), 1);
      float gold = plate(uv, 0.785, cell, vec2(-1.5, 1.4), 2);
      float key = max(shapeLine(uv, 1.15 * p), 0.0);
      // ink sits unevenly: tiny skips and a soft roller mottling
      float skip = (0.9 + 0.1 * vnoise(g * resolution.y / (1.6 * p))) * (0.88 + 0.2 * fbm(g * 7.0));
      vec3 col = vec3(0.965, 0.94, 0.885) * (0.975 + 0.04 * vnoise(g * 420.0));
      col *= mix(vec3(1.0), vec3(1.0, 0.80, 0.16), gold * skip);
      col *= mix(vec3(1.0), vec3(1.0, 0.36, 0.42), pink * skip);
      col *= mix(vec3(1.0), vec3(0.12, 0.42, 0.70), blue * skip);
      col = mix(col, vec3(0.09, 0.13, 0.33), key * 0.92 * skip);
      outputColor = vec4(dec(col), 1.0);
    }`,

  pixel: common + lines + /* glsl */ `
    float bayer(vec2 p) {
      p = mod(floor(p), 4.0);
      float a = mod(p.x, 2.0), b = mod(p.y, 2.0), c = floor(p.x / 2.0), d = floor(p.y / 2.0);
      float lo = mod(a + b, 2.0) * 2.0 + b, hi = mod(c + d, 2.0) * 2.0 + d;
      return (lo * 4.0 + hi + 0.5) / 16.0;
    }
    vec3 pal(int i) {
      if (i < 8) return i == 0 ? vec3(.055,.035,.12) : i == 1 ? vec3(.11,.09,.24) : i == 2 ? vec3(.16,.17,.40) : i == 3 ? vec3(.20,.29,.60) : i == 4 ? vec3(.30,.46,.78) : i == 5 ? vec3(.47,.70,.88) : i == 6 ? vec3(.73,.88,.93) : vec3(1.,.98,.92);
      if (i < 16) return i == 8 ? vec3(.21,.08,.16) : i == 9 ? vec3(.36,.13,.17) : i == 10 ? vec3(.55,.21,.18) : i == 11 ? vec3(.75,.35,.20) : i == 12 ? vec3(.91,.54,.27) : i == 13 ? vec3(.98,.75,.42) : i == 14 ? vec3(1.,.90,.66) : vec3(.84,.70,.62);
      if (i < 24) return i == 16 ? vec3(.65,.51,.50) : i == 17 ? vec3(.46,.35,.42) : i == 18 ? vec3(.31,.23,.34) : i == 19 ? vec3(.08,.20,.18) : i == 20 ? vec3(.14,.36,.22) : i == 21 ? vec3(.33,.55,.25) : i == 22 ? vec3(.62,.75,.36) : vec3(.90,.80,.72);
      return i == 24 ? vec3(.75,.16,.24) : i == 25 ? vec3(.93,.36,.40) : i == 26 ? vec3(.45,.24,.55) : i == 27 ? vec3(.62,.57,.72) : i == 28 ? vec3(.80,.77,.83) : i == 29 ? vec3(.93,.78,.18) : i == 30 ? vec3(.10,.48,.50) : vec3(.42,.42,.50);
    }
    void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
      float cell = max(2.0, floor(resolution.y / 270.0));
      vec2 id = floor(uv * resolution / cell);
      vec2 cu = (id + 0.5) * cell / resolution;
      vec3 c = vec3(0);
      for (int i = 0; i < 4; i++) c += at(cu + (vec2(mod(float(i), 2.0), float(i / 2)) - 0.5) * 0.5 * cell * texelSize);
      c /= 4.0;
      c = clamp(mix(vec3(lum(c)), c, 1.12) * 1.04, 0.0, 1.0);
      float ln = shapeLine(cu, cell * 0.55);
      c = mix(c, c * vec3(0.36, 0.28, 0.42), ln * 0.85);
      c += (bayer(id) - 0.5) * 0.075;
      vec3 best = vec3(0); float lo = 1e9;
      for (int i = 0; i < 32; i++) {
        vec3 q = pal(i); vec3 d = c - q; float dl = lum(d);
        float e = dot(d, d) + dl * dl * 1.5;
        if (e < lo) { lo = e; best = q; }
      }
      outputColor = vec4(dec(best), 1.0);
    }`,
};

class LabEffect extends Effect {
  private sinceSky = 1;

  constructor(style: Style, normalTexture: THREE.Texture | null) {
    super(`Lab_${style}`, FRAG[style], {
      attributes: style === "lofi" ? EffectAttribute.DEPTH : EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, THREE.Uniform>([
        ["tNormal", new THREE.Uniform(normalTexture)],
        ["uNight", new THREE.Uniform(0)],
        ...["uIntro", "uPen", "uPaint", "uByHand", "uTrace"].map((k): [string, THREE.Uniform] => [k, new THREE.Uniform(0)]),
        ["tTimes", new THREE.Uniform(null)],
      ]),
    });
  }

  update(_renderer: THREE.WebGLRenderer, _input: THREE.WebGLRenderTarget, dt = 0) {
    const u = (k: string) => this.uniforms.get(k)!;
    const p = introProgress();
    if (p < 1 || u("uIntro").value < 1) {
      u("uIntro").value = p;
      u("uTrace").value = tracing.on ? 1 : 0;
      const { pen, paint } = introStage(p);
      u("uPen").value = pen;
      u("uPaint").value = paint;
      const sketch = introKind() === "pencil" ? getSketch() : null;
      u("uByHand").value = sketch ? 1 : 0;
      if (sketch && !u("tTimes").value) {
        const times = new THREE.DataTexture(sketch.times, sketch.width, sketch.height, THREE.RedFormat);
        times.unpackAlignment = 1;
        times.needsUpdate = true;
        u("tTimes").value = times;
      }
      if (p >= 1) {
        u("tTimes").value?.dispose();
        u("tTimes").value = null;
      }
    }
    if ((this.sinceSky += dt) < 0.5) return;
    this.sinceSky = 0;
    const { hour, weather } = liveSky();
    this.uniforms.get("uNight")!.value = 1 - skyState(hour, weather).day;
  }
}

/** Before the pencil starts, takes one look at the room's outlines (behind the paper) and plans its strokes. */
function SketchPlan() {
  const settled = useRef(0);
  useFrame(() => {
    const { sceneReady, introDone } = useStore.getState();
    if (!sceneReady || introDone || introKind() !== "pencil" || settled.current > 3) return;
    tracing.on = ++settled.current === 3; // the camera has reached its place by now
  });
  // After the composer has drawn (priority 1), while the picture can still be read.
  useFrame(({ gl }) => {
    if (!tracing.on) return;
    tracing.on = false;
    const from = gl.domElement;
    const k = TRACE_SIZE / Math.max(from.width, from.height);
    const c = document.createElement("canvas");
    c.width = Math.round(from.width * k);
    c.height = Math.round(from.height * k);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(from, 0, 0, c.width, c.height);
    const sketch = traceSketch(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (sketch) setSketch(sketch);
  }, 2);
  return null;
}

function Lab({ style }: { style: Style }) {
  const { normalPass } = useContext(EffectComposerContext);
  const camera = useThree((s) => s.camera);
  useNoInkLayer(style !== "watercolor"); // watercolor keeps <Ink />, which already does this
  const node = useMemo(() => {
    const effect = new LabEffect(style, normalPass?.texture ?? null);
    // The others get their own pass, so they repaint the finished picture (glow and tone mapping included).
    return style === "lofi" ? effect : new EffectPass(camera, effect);
  }, [camera, style, normalPass]);
  return <primitive object={node} dispose={null} />;
}

export function LabEffects({ style }: { style: Style }) {
  const high = useStore((s) => s.quality) === "high";
  useEffect(() => {
    document.documentElement.dataset.style = style;
  }, [style]);

  if (style === "lofi")
    return (
      <EffectComposer multisampling={high ? 4 : 0} enableNormalPass>
        <Lab style={style} />
        <SketchPlan />
      </EffectComposer>
    );
  return (
    <EffectComposer multisampling={high ? 4 : 0} enableNormalPass>
      {style === "watercolor" && <Ink />}
      <Bloom mipmapBlur intensity={style === "pixel" ? 0.6 : 0.4} luminanceThreshold={0.75} luminanceSmoothing={0.35} radius={0.85} />
      <PaintGrade />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Lab style={style} />
    </EffectComposer>
  );
}
