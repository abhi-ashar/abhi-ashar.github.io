// The sheet of paper itself: a tiny WebGL program that shows two still pictures of the room (its pencil
// lines and the painted scene) through whatever the pencil and brush have reached so far. Far cheaper than
// rendering the 3D room, so the drawing stays smooth on any device.

import type { Sketch } from "./sketch";

const VERT = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  uv = vec2(p.x + 1.0, 1.0 - p.y) * 0.5; // from the top left
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D tLines, tPainted, tTimes;
uniform float uPen, uPaint, uByHand, uAspect, uBrush;

float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }

void main() {
  const vec3 paper = vec3(0.957, 0.933, 0.882); // same as --paper in globals.css
  const vec3 graphite = vec3(0.24, 0.22, 0.25);
  vec2 g = uv * vec2(uAspect, 1.0);
  vec3 c = paper;

  if (uPen > 0.0) {
    float outline, shading;
    if (uByHand > 0.5) {
      vec2 b = texture(tTimes, uv).rg;
      float t = (b.r * 65280.0 + b.g * 255.0) / 65535.0;
      outline = smoothstep(t - 0.001, t + 0.007, uPen);
      shading = smoothstep(t + 0.01, t + 0.10, uPen * 1.11); // shading follows softly behind the outline
    } else {
      float t = 0.72 * length((uv - vec2(0.47, 0.54)) * vec2(1.15, 1.0)) / 0.75 + 0.42 * (fbm(g * 3.5) - 0.2);
      outline = shading = smoothstep(t, t + 0.14, uPen * 1.16);
    }
    vec3 lines = texture(tLines, uv).rgb;
    c = mix(paper, graphite, max(lines.r * outline, lines.g * shading));
  }

  if (uPaint > 0.0) {
    // Broad, dry-edged strokes; the wet edge bulges ahead wherever the brush is.
    float bristle = fbm(vec2(g.x * 2.2, g.y * 13.0)) * 0.20 + fbm(g * 2.4 + 5.0) * 0.20;
    float near = exp(-pow((uv.y - uBrush) / 0.17, 2.0)) * 0.12 * smoothstep(0.0, 0.12, uPaint);
    float front = uPaint * 1.44 + near - (uv.x * 0.88 + uv.y * 0.10 + bristle);
    vec3 wet = texture(tPainted, uv).rgb * mix(0.88, 1.0, smoothstep(0.02, 0.22, front));
    c = mix(c, wet, smoothstep(0.0, 0.03, front));
  }
  color = vec4(c, 1.0);
}`;

/** Where the wet edge is at the brush's height, 0..1 across (matches \`front\` above). */
export const wetEdge = (paint: number, brushY: number) => (paint * 1.44 + 0.12 * Math.min(1, paint / 0.12) - 0.1 * brushY - 0.23) / 0.88;

export type View = { pen: number; paint: number; brushY: number };

export function createReveal(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" }) as WebGL2RenderingContext | null;
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindVertexArray(gl.createVertexArray());
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u = { pen: at("uPen"), paint: at("uPaint"), byHand: at("uByHand"), aspect: at("uAspect"), brush: at("uBrush") };
  ["tLines", "tPainted", "tTimes"].forEach((name, unit) => gl.uniform1i(at(name), unit));

  const texture = (unit: number, filter: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  };

  return {
    picture(which: "lines" | "painted", image: ImageBitmap) {
      texture(which === "lines" ? 0 : 1, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    },
    plan(sketch: Sketch) {
      texture(2, gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, sketch.width, sketch.height, 0, gl.RG, gl.UNSIGNED_BYTE, sketch.times);
      gl.uniform1f(u.byHand, 1);
    },
    draw({ pen, paint, brushY }: View) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(u.aspect, canvas.width / canvas.height);
      gl.uniform1f(u.pen, pen);
      gl.uniform1f(u.paint, paint);
      gl.uniform1f(u.brush, brushY);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
