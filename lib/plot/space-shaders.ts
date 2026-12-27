// How surfaces and lines are painted. Every pixel is a share of one colour laid
// over the paper: full where the light falls, less in the shade. In the dark the
// shade is dark and on white it is pale, and lib/draw/recolor.ts can turn a
// picture on white into one in the dark, because it reads just those shares.
import { DEEP } from "./space-view";

export const SHADE = {
  /** Turned away from the light, and facing it. */
  dim: 0.46,
  lit: 1,
  /** What is left where the surface is seen from its side, and at the back of the box. */
  rim: 0.7,
  far: 0.8,
  /** Of the lines on it. */
  line: 0.64,
  /** The least any of it comes to. */
  least: 0.32,
};
/** How much of a see-through surface there is, straight on and from its side. */
export const CLEAR = { face: 0.44, rim: 0.86 };

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

const EYE = /* glsl */ `
uniform mat3 uTurn;
uniform vec4 uLens;
uniform vec3 uPivot;
uniform float uAway;
uniform float uLift;
/** Lifted a little towards the eye: only in how deep it is, not in where it is seen. */
vec4 seen(vec3 p, float lift) {
  vec3 v = uTurn * (p - uPivot);
  float w = uAway - v.z;
  float near = uAway * (1.0 - ${f(DEEP)});
  float far = uAway * (1.0 + ${f(DEEP)});
  float span = 2.0 * far * near / (far - near);
  return vec4(v.xy * uLens.xy + uLens.zw * w, (far + near) / (far - near) * w - span * (1.0 + lift / uAway), w);
}
`;

/** See-through surfaces are taken apart into layers, the nearest first; see Stage.layers. */
const LAYER = /* glsl */ `
uniform vec3 uInk;
uniform float uFlat;
uniform float uLayer;
uniform float uShare;
uniform highp sampler2D uBefore;
out vec4 painted;
void lay(vec3 color, float alpha) {
  alpha *= uShare;
  if (alpha <= 0.002) discard;
  if (uFlat > 0.5) {
    painted = vec4(uInk, 1.0);
    return;
  }
  if (uLayer > 0.5) {
    if (uLayer > 1.5 && gl_FragCoord.z <= texelFetch(uBefore, ivec2(gl_FragCoord.xy), 0).r + 1e-6) discard;
    painted = vec4(color * alpha, alpha);
  } else painted = vec4(color, alpha);
}
`;

export const SURFACE = {
  vertex: /* glsl */ `
in vec3 position;
in vec3 upright;
in vec3 lines;
uniform vec3 uScale;
uniform vec3 uShift;
out vec3 vMade;
out vec3 vPlace;
out vec3 vUpright;
out vec3 vLines;
${EYE}
void main() {
  vMade = position;
  vPlace = position * uScale + uShift;
  vUpright = upright / uScale;
  vLines = lines;
  gl_Position = seen(vPlace, uLift);
}`,
  fragment: /* glsl */ `
precision highp float;
uniform mat3 uTurn;
uniform vec3 uPivot;
uniform float uAway;
uniform vec3 uPaper;
uniform float uDots;
uniform float uClear;
uniform float uSolid;
uniform float uPale;
in vec3 vMade;
in vec3 vPlace;
in vec3 vUpright;
in vec3 vLines;
${LAYER}
/** How much of the pixel a line at every whole number of l takes. */
float line(float l, float along) {
  float across = abs(dFdx(l)) + abs(dFdy(l));
  if (across < 1e-9) return 0.0;
  float from = abs(fract(l - 0.5) - 0.5) / across;
  float on = clamp(0.5 * uDots + 0.5 - from, 0.0, 1.0);
  // Neither where they are too close to tell apart, nor on a face that lies along one.
  return on * smoothstep(0.34, 0.12, across * uDots) * smoothstep(0.12, 0.6, across / along);
}
float lines(vec3 l, float along) { return max(max(line(l.x, along), line(l.y, along)), line(l.z, along)); }
void main() {
  // Cut off at the sides of the box, and of the one it was made for.
  float side = 1.0 - max(max(abs(vPlace.x), abs(vPlace.y)), abs(vPlace.z));
  float made = 1.0 - max(max(abs(vMade.x), abs(vMade.y)), abs(vMade.z));
  float there = clamp(min(side / max(fwidth(side), 1e-9), made / max(fwidth(made), 1e-9)) + 1.02, 0.0, 1.0);

  vec3 n = normalize(uTurn * vUpright);
  vec3 at = uTurn * vPlace;
  vec3 look = normalize(vec3(0.0, 0.0, uAway) - uTurn * (vPlace - uPivot));
  float facing = dot(n, look);
  if (facing < 0.0) { n = -n; facing = -facing; }
  // One soft lamp, up and to the left of whoever looks.
  float light = 0.5 + 0.5 * dot(n, normalize(vec3(-0.45, 0.62, 0.64)));
  float lit = smoothstep(0.2, 1.0, light);
  float rim = 1.0 - smoothstep(0.0, 0.5, facing);
  float near = smoothstep(-1.6, 1.0, at.z);
  float along = length(dFdx(vPlace)) + length(dFdy(vPlace));
  // The lines at the numbers of the box, and fainter ones halfway between them.
  float on = max(lines(vLines, along), 0.4 * lines(vLines * 2.0, along));
  float share = mix(${f(SHADE.dim)}, ${f(SHADE.lit)}, lit) * mix(1.0, ${f(SHADE.rim)}, rim * rim) * mix(${f(SHADE.far)}, 1.0, near);
  share = max(share * mix(1.0, ${f(SHADE.line)}, on), ${f(SHADE.least)});
  // On a white page it is the light that is pale, and the shade that is full.
  if (uPale > 0.5) share = min((mix(1.0, 0.66, lit) + 0.1 * rim * rim) * mix(0.82, 1.0, near) + 0.3 * on, 1.12);

  float alpha = there;
  if (uClear > 0.5 && uSolid < 0.5) alpha *= max(mix(${f(CLEAR.face)}, ${f(CLEAR.rim)}, rim), on * 0.7);
  lay(mix(uPaper, uInk, share), alpha);
}`,
};

/** The kinds of ends and points a line is made of. */
export const KIND = { line: 0, dashed: 1, dotted: 2, open: 3, cross: 4 };

/** Lines of so many pixels wide, and points, which are lines without a length. */
export const STROKE = {
  vertex: /* glsl */ `
in vec2 position;
in vec3 a;
in vec3 b;
in vec2 run;
in float tone;
uniform vec3 uScale;
uniform vec3 uShift;
uniform vec2 uSize;
uniform float uHalf;
out vec2 vAt;
out float vLong;
out vec2 vRun;
out float vTone;
out float vDepth;
${EYE}
void main() {
  gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  vec3 p = a * uScale + uShift;
  vec3 q = b * uScale + uShift;
  // Cut off at the sides of the box.
  vec3 d = q - p;
  vec2 kept = vec2(0.0, 1.0);
  for (int k = 0; k < 3; k++) {
    if (abs(d[k]) < 1e-9) {
      if (abs(p[k]) > 1.0001) return;
      continue;
    }
    vec2 cut = (vec2(-1.0001, 1.0001) - p[k]) / d[k];
    kept = vec2(max(kept.x, min(cut.x, cut.y)), min(kept.y, max(cut.x, cut.y)));
  }
  if (kept.x > kept.y) return;
  vec4 from = seen(p + d * kept.x, uLift);
  vec4 to = seen(p + d * kept.y, uLift);
  vec2 s = from.xy / from.w * uSize * 0.5;
  vec2 t = to.xy / to.w * uSize * 0.5;
  float size = length(t - s);
  vec2 way = size > 1e-3 ? (t - s) / size : vec2(1.0, 0.0);
  float reach = uHalf + 1.0;
  vec2 corner = vec2(position.y * size + (position.y * 2.0 - 1.0) * reach, position.x * reach);
  vec2 at = s + way * corner.x + vec2(-way.y, way.x) * corner.y;
  // It is as deep past its ends as the line would be there, or a line on a floor would come out of it.
  float past = size > 1e-3 ? clamp(corner.x / size, -1.0, 2.0) : position.y;
  float depth = mix(from.z / from.w, to.z / to.w, past);
  vAt = corner;
  vLong = size;
  vRun = mix(vec2(run.x), vec2(run.y), kept);
  vTone = tone;
  vDepth = (uTurn * (p + d * (position.y > 0.5 ? kept.y : kept.x))).z;
  gl_Position = vec4(at / uSize * 2.0, depth, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
uniform vec3 uPaper;
uniform float uDots;
uniform float uHalf;
uniform float uUnit;
uniform float uFade;
uniform float uBeside;
uniform int uKind;
in vec2 vAt;
in float vLong;
in vec2 vRun;
in float vTone;
in float vDepth;
${LAYER}
float cover(float from) { return clamp((uHalf - from) * uDots + 0.5, 0.0, 1.0); }
void main() {
  float past = vAt.x - clamp(vAt.x, 0.0, vLong);
  // The paper round a curve is only beside it: past the end of one line it would cover the next.
  if (uBeside > 0.5 && abs(past) > 0.01) discard;
  float from = length(vec2(past, vAt.y));
  float share = vTone * mix(1.0, mix(0.72, 1.0, smoothstep(-1.5, 0.9, vDepth)), uFade);
  if (uKind == ${KIND.dashed} || uKind == ${KIND.dotted}) {
    // Dashes are so long on the curve itself, and shorter where it goes into the picture.
    float thick = 2.0 * uHalf;
    float period = (uKind == ${KIND.dashed} ? 7.0 + 2.6 * thick : 3.0 + 1.9 * thick) / uUnit;
    float dash = uKind == ${KIND.dashed} ? (4.0 + 1.0 * thick) / uUnit : 0.0;
    float each = max(vLong, 1e-3) / max(vRun.y - vRun.x, 1e-9);
    float s = vRun.x + vAt.x / each;
    float off = max(abs(mod(s, period) - 0.5 * period) - 0.5 * dash, 0.0) * each;
    from = max(length(vec2(off, vAt.y)), from);
  }
  if (uKind == ${KIND.open}) {
    // A ring with paper in it.
    float ring = clamp((from - (uHalf - 1.6)) * uDots + 0.5, 0.0, 1.0);
    lay(mix(uPaper, uInk, share * ring), cover(from));
  } else if (uKind == ${KIND.cross}) {
    vec2 at = abs(vec2(vAt.x + vAt.y, vAt.x - vAt.y)) * 0.7071;
    float bar = min(max(at.x - uHalf + 1.0, at.y - 1.0), max(at.y - uHalf + 1.0, at.x - 1.0));
    lay(mix(uPaper, uInk, share), clamp(0.5 - bar * uDots, 0.0, 1.0));
  } else lay(mix(uPaper, uInk, share), cover(from));
}`,
};

/** A layer over what is there already. */
export const SHEET = {
  vertex: /* glsl */ `
in vec2 position;
out vec2 vAt;
void main() {
  vAt = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}`,
  fragment: /* glsl */ `
precision highp float;
uniform sampler2D uSheet;
in vec2 vAt;
out vec4 painted;
void main() { painted = texture(uSheet, vAt); }`,
};
