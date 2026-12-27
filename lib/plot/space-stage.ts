// Draws the box and what is in it, with three.js. It is told where the eye is
// (space-view.ts) and has no opinion about it. The live view has one stage for
// as long as it is open, a picture has one for a moment.
import {
  AddEquation, BufferAttribute, BufferGeometry, Camera, CustomBlending, DepthTexture, DoubleSide, FloatType, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, NearestFilter,
  NoBlending, OneFactor, OneMinusDstAlphaFactor, OneMinusSrcAlphaFactor, RawShaderMaterial, Scene as Group, WebGLRenderer, WebGLRenderTarget, ZeroFactor, type BlendingDstFactor, type BlendingSrcFactor, type IUniform,
} from "three";
import { rgb } from "@/lib/draw/palette";
import type { Built } from "./engine";
import type { Shown } from "./space";
import type { Box, Trail } from "./solids";
import { KIND, SHEET, STROKE, SURFACE } from "./space-shaders";
import { away, EDGES, moved, stops, type Eye, type V3 } from "./space-view";
import { WIDTHS, type Settings } from "./state";

/** How much nearer lines are than they really are, so that the surface they lie on doesn't swallow them. */
const LIFT = { grid: -0.012, axis: 0.012, halo: 0.02, line: 0.032, dotHalo: 0.045, dot: 0.055, row: 0.0004 };
/** Paper around a line, in pixels, which shows what passes in front of what. */
const HALO = 1.6;
const DOTS = [3.2, 4.6, 6.6];
/** The surfaces one behind the other that see-through ones show. Of what is further back too little is left to see. */
const LAYERS = 6;
/** A surface that goes on for ever is cut off here: 1 is the side of the box. */
const FARTHEST = 4;

export type Paints = {
  ink: string;
  paper: string;
  of(color: string): string;
  /** Light is pale and shade is full, as is natural on a white page. Not for a picture: see space-shaders.ts. */
  pale: boolean;
};
export type View = { eye: Eye; box: Box; settings: Settings; paints: Paints };

/** Surfaces and the box, and the lines and points of the person's own. */
const [SOLID, MARKS] = [0, 1];
const PLAIN = { minFilter: NearestFilter, magFilter: NearestFilter } as const;

const color = (hex: string) => (rgb(hex) ?? [0, 0, 0]).map((v) => v / 255);
type Uniforms = Record<string, IUniform>;

/** The four corners of what a line is painted on: `x` across it, `y` along it. */
const CORNERS = new Float32Array([-1, 0, 1, 0, -1, 1, 1, 1]);
/** Seven numbers for each line: where from, where to, how far along the curve that is, and how strong. */
class Strokes {
  private readonly a: number[] = [];
  private readonly b: number[] = [];
  private readonly run: number[] = [];
  private readonly tone: number[] = [];
  add(a: ArrayLike<number>, b: ArrayLike<number>, tone = 1, from = 0, to = 0) {
    this.a.push(a[0], a[1], a[2]);
    this.b.push(b[0], b[1], b[2]);
    this.run.push(from, to);
    this.tone.push(tone);
  }
  geometry() {
    const made = new InstancedBufferGeometry();
    made.setAttribute("position", new BufferAttribute(CORNERS, 2));
    made.setIndex([0, 1, 2, 2, 1, 3]);
    for (const [name, all, size] of [["a", this.a, 3], ["b", this.b, 3], ["run", this.run, 2], ["tone", this.tone, 1]] as const)
      made.setAttribute(name, new InstancedBufferAttribute(Float32Array.from(all), size));
    made.instanceCount = this.tone.length;
    return made;
  }
}
const length = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const less = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (a: V3, b: V3, by: number): V3 => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];

/** The lines of a curve, with how far along it each is for the dashes. */
function strokesOf({ at, starts }: Trail) {
  const made = new Strokes();
  for (let i = 0; i < starts.length; i++) {
    let run = 0;
    for (let k = starts[i]; k + 1 < (starts[i + 1] ?? at.length / 3); k++) {
      const [a, b] = [at.subarray(3 * k, 3 * k + 3), at.subarray(3 * k + 3, 3 * k + 6)];
      const next = run + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      made.add(a, b, 1, run, next);
      run = next;
    }
  }
  return made.geometry();
}
/** The lines of vectors up to their heads, and the heads: cones that look the same size from every side. */
function arrowsOf({ at, starts }: Trail, { scale, shift }: { scale: V3; shift: V3 }, unit: number, width: number) {
  const lines = new Strokes();
  const place: number[] = [];
  const upright: number[] = [];
  const index: number[] = [];
  const point = (k: number) => [0, 1, 2].map((i) => at[3 * k + i] * scale[i] + shift[i]) as V3;
  for (let i = 0; i < starts.length; i++) {
    const last = (starts[i + 1] ?? at.length / 3) - 1;
    for (let k = starts[i]; k < last; k++) {
      const [a, b] = [point(k), point(k + 1)];
      const whole = less(b, a);
      const size = length(whole);
      if (!(size > 1e-9)) continue;
      const way = whole.map((v) => v / size) as V3;
      if (k < last - 1) {
        lines.add(a, b, 1, 0, size);
        continue;
      }
      const long = Math.min((9 + 2.6 * width) / unit, size * 0.7);
      const wide = long * 0.36;
      const foot = along(b, way, -long);
      lines.add(a, foot, 1, 0, size - long);
      const side = cross(way, Math.abs(way[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
      const u = side.map((v) => v / length(side)) as V3;
      const v = cross(way, u);
      const ROUND = 20;
      const first = place.length / 3;
      for (let n = 0; n <= ROUND; n++) {
        const angle = (2 * Math.PI * n) / ROUND;
        const out = along(u.map((c) => c * Math.cos(angle)) as V3, v, Math.sin(angle));
        const rim = along(foot, out, wide);
        // The side of the cone and its floor, each with a way up of its own.
        const slope = along(out, way, wide / long);
        for (const [p, up] of [[b, slope], [rim, slope], [rim, way.map((c) => -c) as V3], [foot, way.map((c) => -c) as V3]] as const) {
          place.push(...p);
          upright.push(...up);
        }
        if (!n) continue;
        const [here, before] = [first + 4 * n, first + 4 * (n - 1)];
        index.push(before, before + 1, here + 1, before + 2, before + 3, here + 2);
      }
    }
  }
  return { lines: lines.geometry(), heads: solid(Float32Array.from(place), Float32Array.from(upright), new Float32Array(place.length).fill(0.5), index) };
}
function solid(at: Float32Array, upright: Float32Array, lines: Float32Array, index: Uint32Array | number[]) {
  const made = new BufferGeometry();
  made.setAttribute("position", new BufferAttribute(at, 3));
  made.setAttribute("upright", new BufferAttribute(upright, 3));
  made.setAttribute("lines", new BufferAttribute(lines, 3));
  made.setIndex(new BufferAttribute(index instanceof Uint32Array ? index : Uint32Array.from(index), 1));
  return made;
}

/** Squares are cut in two along their crease, so that a ridge is a line and not a saw. */
function folded(normal: Float32Array, index: Uint32Array) {
  const made = index.slice();
  const alike = (a: number, b: number) => normal[3 * a] * normal[3 * b] + normal[3 * a + 1] * normal[3 * b + 1] + normal[3 * a + 2] * normal[3 * b + 2];
  for (let i = 0; i + 5 < made.length; i += 3) {
    const [a, b, c, d] = [index[i], index[i + 1], index[i + 2], index[i + 5]];
    if (index[i + 3] !== a || index[i + 4] !== c) continue;
    if (alike(b, d) > alike(a, c) + 1e-3) made.set([a, b, d, b, c, d], i);
    i += 3;
  }
  return made;
}

/** One thing in the box: up to three meshes, and how to put it in another box or colour. */
type Piece = { all: Mesh<BufferGeometry, RawShaderMaterial>[]; place(shown: Shown, view: View, order: number): void };

export class Stage {
  readonly renderer: WebGLRenderer;
  private readonly camera = new Camera();
  private readonly scene = new Group();
  private readonly pieces = new Map<Built, Piece>();
  private readonly frame: Piece[];
  /** To be given back once the frame that replaces them is drawn. */
  private spent: { dispose(): void }[] = [];
  private smooth?: WebGLRenderTarget;
  private closed = false;
  private layered?: { pair: WebGLRenderTarget[]; sum: WebGLRenderTarget };
  private readonly over: Mesh<BufferGeometry, RawShaderMaterial>;
  private readonly overScene = new Group();
  private readonly shared = {
    uTurn: { value: [1, 0, 0, 0, 1, 0, 0, 0, 1] as number[] },
    uLens: { value: [1, 1, 0, 0] as number[] },
    uPivot: { value: [0, 0, 0] as number[] },
    uAway: { value: 1 },
    uSize: { value: [1, 1] as number[] },
    uUnit: { value: 1 },
    uDots: { value: 1 },
    uPaper: { value: [0, 0, 0] as number[] },
    uClear: { value: 0 },
    uPale: { value: 0 },
    uFlat: { value: 0 },
    uLayer: { value: 0 },
    uBefore: { value: null as DepthTexture | null },
  };

  /** Throws where there is no WebGL. */
  constructor(readonly canvas: HTMLCanvasElement) {
    // Edges are smoothed in a target of our own. With the canvas's own "antialias", Chrome on Linux
    // with an NVIDIA card leaves things out of the first frames, and nothing draws them again.
    const context = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false });
    if (!context) throw Error("There is no WebGL here.");
    this.renderer = new WebGLRenderer({ canvas, context });
    this.renderer.autoClear = false;
    this.renderer.sortObjects = false;
    const cover = new BufferGeometry().setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
    this.over = new Mesh(cover, new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: SHEET.vertex, fragmentShader: SHEET.fragment, uniforms: { uSheet: { value: null } }, depthTest: false, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation }));
    this.over.frustumCulled = false;
    this.overScene.add(this.over);
    this.frame = [this.room(), this.axes()];
    for (const piece of this.frame) this.scene.add(...piece.all);
    for (const mesh of this.frame.flatMap((piece) => piece.all)) mesh.layers.set(SOLID);
    this.camera.layers.enableAll();
  }

  private mesh(source: { vertex: string; fragment: string }, own: Uniforms, geometry = new BufferGeometry()) {
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: source.vertex,
      fragmentShader: source.fragment,
      uniforms: { ...this.shared, ...own },
      side: DoubleSide,
      // The smooth edges are worked out in the shader and become as many of the pixel's samples,
      // so that what is drawn later is still right behind them.
      blending: NoBlending,
      alphaToCoverage: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    return mesh;
  }
  private stroke(geometry?: BufferGeometry) {
    const mesh = this.mesh(STROKE, { uInk: { value: [0, 0, 0] }, uShare: { value: 1 }, uScale: { value: [1, 1, 1] }, uShift: { value: [0, 0, 0] }, uLift: { value: 0 }, uHalf: { value: 0.5 }, uFade: { value: 0 }, uBeside: { value: 0 }, uKind: { value: KIND.line } }, geometry);
    mesh.layers.set(MARKS);
    return mesh;
  }
  private surface(geometry?: BufferGeometry) {
    return this.mesh(SURFACE, { uInk: { value: [0, 0, 0] }, uShare: { value: 1 }, uScale: { value: [1, 1, 1] }, uShift: { value: [0, 0, 0] }, uLift: { value: 0 }, uSolid: { value: 0 } }, geometry);
  }
  private set(mesh: Mesh<BufferGeometry, RawShaderMaterial>, values: Record<string, unknown>) {
    for (const [name, value] of Object.entries(values)) mesh.material.uniforms[name].value = value;
  }

  /** The back walls with their grid, and the edges of the box that don't stand in front of what is in it. */
  private room(): Piece {
    const mesh = this.stroke();
    return {
      all: [mesh],
      place: (_, { eye, box, settings, paints }) => {
        const lines = new Strokes();
        const all = stops(box, settings.axis);
        // A wall comes and goes softly while the box is turned past it.
        const wall = (axis: number, end: number) => Math.min(1, Math.max(0, away(eye, axis, end) / 1.2));
        for (const axis of settings.grid === "none" ? [] : [0, 1, 2])
          for (const end of [-1, 1]) {
            const tone = 0.13 * wall(axis, end);
            if (tone < 0.01) continue;
            const [b, c] = [0, 1, 2].filter((k) => k !== axis);
            for (const [k, across] of [[b, c], [c, b]])
              for (const { at } of all[k]) {
                if (Math.abs(at) > 0.999) continue;
                const [from, to]: V3[] = [[0, 0, 0], [0, 0, 0]];
                (from[axis] = to[axis] = end), (from[k] = to[k] = at), (from[across] = -1), (to[across] = 1);
                lines.add(from, to, tone);
              }
          }
        for (const { from, to, faces } of EDGES) {
          const tone = 0.34 * Math.max(...faces.map(([axis, end]) => wall(axis, end)));
          if (tone > 0.01) lines.add(from, to, tone);
        }
        this.spent.push(mesh.geometry);
        mesh.geometry = lines.geometry();
        this.set(mesh, { uInk: color(paints.ink), uLift: LIFT.grid });
      },
    };
  }
  private axes(): Piece {
    const mesh = this.stroke();
    return {
      all: [mesh],
      place: (_, { box, settings, paints }) => {
        const lines = new Strokes();
        const zero = moved({ x: [-1, 1], y: [-1, 1], z: [-1, 1] }, box).shift;
        for (const axis of settings.axes ? [0, 1, 2] : []) {
          const [from, to]: V3[] = [[...zero], [...zero]];
          (from[axis] = -1), (to[axis] = 1);
          lines.add(from, to, 0.62);
        }
        this.spent.push(mesh.geometry);
        mesh.geometry = lines.geometry();
        this.set(mesh, { uInk: color(paints.ink), uLift: LIFT.axis, uHalf: 0.65, uFade: 1 });
      },
    };
  }

  private piece(built: Built): Piece {
    if (built.as === "mesh") {
      const { at, normal, lines, index } = built.mesh;
      const near = at.every((v) => Math.abs(v) <= FARTHEST) ? at : at.map((v) => Math.min(FARTHEST, Math.max(-FARTHEST, v)));
      const mesh = this.surface(solid(near, normal, lines, folded(normal, index)));
      return { all: [mesh], place: ({ look, box }, view, order) => this.set(mesh, { uInk: color(view.paints.of(look.color)), uShare: look.opacity ?? 1, uLift: -order * LIFT.row, ...inUniforms(box, view.box) }) };
    }
    if (built.as === "points") {
      const dots = new Strokes();
      for (let i = 0; i < built.at.length; i += 3) dots.add(built.at.subarray(i, i + 3), built.at.subarray(i, i + 3));
      const geometry = dots.geometry();
      const [halo, dot] = [this.stroke(geometry), this.stroke(geometry)];
      return {
        all: [halo, dot],
        place: ({ look, box }, view) => {
          const uHalf = DOTS[look.width ?? 1];
          const uShare = look.opacity ?? 1;
          const uKind = look.dot === "open" ? KIND.open : look.dot === "cross" ? KIND.cross : KIND.line;
          this.set(halo, { ...inUniforms(box, view.box), uShare, uInk: color(view.paints.paper), uHalf: uHalf + HALO, uLift: LIFT.dotHalo });
          this.set(dot, { ...inUniforms(box, view.box), uShare, uInk: color(view.paints.of(look.color)), uHalf: uHalf + (uKind === KIND.cross ? 1 : 0), uLift: LIFT.dot, uKind });
          halo.visible = uKind !== KIND.cross && !view.settings.clear;
        },
      };
    }
    const arrow = built.arrow && this.surface();
    const geometry = arrow ? undefined : strokesOf(built.trail);
    const [halo, line] = [this.stroke(geometry), this.stroke(geometry)];
    return {
      all: arrow ? [halo, line, arrow] : [halo, line],
      place: ({ look, box }, view) => {
        const width = WIDTHS[look.width ?? 1];
        const uInk = color(view.paints.of(look.color));
        const uShare = look.opacity ?? 1;
        let at = inUniforms(box, view.box);
        if (arrow) {
          // The heads keep their size when the box is zoomed, so they are made for every box.
          const { lines, heads } = arrowsOf(built.trail, moved(box, view.box), view.eye.unit, width);
          this.spent.push(line.geometry, arrow.geometry);
          halo.geometry = line.geometry = lines;
          arrow.geometry = heads;
          at = { uScale: [1, 1, 1], uShift: [0, 0, 0] };
          this.set(arrow, { uInk, uShare, uLift: LIFT.line, uSolid: 1 });
        }
        const uKind = look.line === "dashed" ? KIND.dashed : look.line === "dotted" ? KIND.dotted : KIND.line;
        this.set(halo, { ...at, uShare, uInk: color(view.paints.paper), uHalf: width / 2 + HALO, uLift: LIFT.halo, uBeside: 1, uKind });
        this.set(line, { ...at, uInk, uShare, uHalf: width / 2, uLift: LIFT.line, uKind, uFade: 1 });
        halo.visible = !view.settings.clear;
      },
    };
  }

  /** Puts everything where it goes. `dots` is how many pixels of the canvas one of the page's is. */
  private arrange(things: readonly Shown[], view: View, dots: number) {
    const { renderer, shared, scene } = this;
    const { eye, settings, paints } = view;
    // Asking for the size it has already would still throw the canvas away and make a new one.
    const [w, h] = [Math.round(eye.w * dots), Math.round(eye.h * dots)];
    if (this.canvas.width !== w || this.canvas.height !== h) renderer.setSize(w, h, false);
    shared.uTurn.value = [0, 1, 2].flatMap((k) => [eye.right[k], eye.up[k], eye.towards[k]]);
    shared.uLens.value = [(2 * eye.unit * eye.away) / eye.w, (2 * eye.unit * eye.away) / eye.h, (2 * eye.x) / eye.w - 1, 1 - (2 * eye.y) / eye.h];
    shared.uPivot.value = eye.pivot;
    shared.uAway.value = eye.away;
    shared.uSize.value = [eye.w, eye.h];
    shared.uUnit.value = eye.unit;
    shared.uPaper.value = color(paints.paper);
    shared.uClear.value = settings.clear ? 1 : 0;
    shared.uPale.value = paints.pale ? 1 : 0;

    const kept = new Set(things.map((t) => t.built));
    for (const [built, piece] of this.pieces) {
      if (kept.has(built)) continue;
      scene.remove(...piece.all);
      this.pieces.delete(built);
      this.spent.push(...partsOf(piece));
    }
    for (const piece of this.frame) piece.place(undefined as never, view, 0);
    things.forEach((shown, order) => {
      let piece = this.pieces.get(shown.built);
      if (!piece) {
        this.pieces.set(shown.built, (piece = this.piece(shown.built)));
        scene.add(...piece.all);
      }
      piece.place(shown, view, order);
    });

    renderer.setClearColor(paints.paper, 1);
    return { w, h };
  }
  draw(things: readonly Shown[], view: View, dots: number) {
    const { renderer, shared, scene } = this;
    const { w, h } = this.arrange(things, view, dots);
    if (view.settings.clear) {
      renderer.setRenderTarget(null);
      renderer.clear();
      this.layers(w, h, dots);
    } else {
      if (this.smooth?.width !== w || this.smooth.height !== h) {
        this.smooth?.dispose();
        this.smooth = new WebGLRenderTarget(w, h, { samples: 4, ...PLAIN });
      }
      shared.uDots.value = dots;
      shared.uLayer.value = 0;
      renderer.setRenderTarget(this.smooth);
      renderer.clear();
      renderer.render(scene, this.camera);
      this.lay(this.smooth, null, OneFactor, ZeroFactor);
    }
    for (const part of this.spent.splice(0)) part.dispose();
  }
  /**
   * Which colour each pixel has, without light or shade: that of the nearest surface, or of a line or
   * point also when a see-through surface is in front of it. For pictures; see spacePicture.
   */
  hues(things: readonly Shown[], view: View, dots: number) {
    const { renderer, shared, scene, camera } = this;
    const { w, h } = this.arrange(things, view, dots);
    const flat = new WebGLRenderTarget(w, h, PLAIN);
    const lens = shared.uLens.value;
    renderer.setRenderTarget(flat);
    renderer.clear();
    shared.uDots.value = dots;
    shared.uFlat.value = 1;
    camera.layers.set(SOLID);
    // First a little beside where it is, so that the soft edge of a surface has its colour too.
    for (const [x, y] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5], [0, 0]]) {
      shared.uLens.value = [lens[0], lens[1], lens[2] + (2 * x) / w, lens[3] + (2 * y) / h];
      renderer.clearDepth();
      renderer.render(scene, camera);
    }
    renderer.clearDepth();
    camera.layers.set(MARKS);
    renderer.render(scene, camera);
    camera.layers.enableAll();
    shared.uFlat.value = 0;
    this.lay(flat, null, OneFactor, ZeroFactor);
    flat.dispose();
    for (const part of this.spent.splice(0)) part.dispose();
  }

  /**
   * See-through surfaces have to be laid over each other from back to front,
   * also where they cross. So each pixel's surfaces are found one after the
   * other: every time, what is nearest behind the one before.
   */
  private layers(width: number, height: number, dots: number) {
    const { renderer, shared } = this;
    // There is no smoothing of edges here, so it is drawn larger.
    const finer = Math.max(1, Math.ceil(2 / dots));
    const [w, h] = [width * finer, height * finer];
    if (this.layered?.sum.width !== w || this.layered.sum.height !== h) {
      this.freeLayers();
      const pair = [0, 1].map(() => new WebGLRenderTarget(w, h, { ...PLAIN, depthTexture: new DepthTexture(w, h, FloatType) }));
      this.layered = { pair, sum: new WebGLRenderTarget(w, h, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false }) };
    }
    const { pair, sum } = this.layered;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(sum);
    renderer.clear();
    shared.uDots.value = dots * finer;
    for (let i = 0; i < LAYERS; i++) {
      shared.uLayer.value = i ? 2 : 1;
      shared.uBefore.value = i ? pair[1 - (i % 2)].depthTexture : null;
      renderer.setRenderTarget(pair[i % 2]);
      renderer.clear();
      renderer.render(this.scene, this.camera);
      // Under those that are nearer.
      this.lay(pair[i % 2], sum, OneMinusDstAlphaFactor, OneFactor);
    }
    shared.uBefore.value = null;
    this.lay(sum, null, OneFactor, OneMinusSrcAlphaFactor);
  }

  /** Says how long the card needed for what it was told last, in milliseconds. */
  finished(then: (took: number) => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const [started, done] = [performance.now(), gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)];
    if (!done) return;
    gl.flush();
    const look = () => {
      if (this.closed) return;
      if (gl.getSyncParameter(done, gl.SYNC_STATUS) !== gl.SIGNALED) return void setTimeout(look, 8);
      gl.deleteSync(done);
      then(performance.now() - started);
    };
    setTimeout(look, 8);
  }

  /** One picture over another. */
  private lay(from: WebGLRenderTarget, to: WebGLRenderTarget | null, blendSrc: BlendingSrcFactor, blendDst: BlendingDstFactor) {
    const { renderer, over } = this;
    over.material.uniforms.uSheet.value = from.texture;
    Object.assign(over.material, { blendSrc, blendDst });
    renderer.setRenderTarget(to);
    renderer.render(this.overScene, this.camera);
  }
  private freeLayers() {
    for (const target of this.layered ? [...this.layered.pair, this.layered.sum] : []) {
      target.depthTexture?.dispose();
      target.dispose();
    }
    this.layered = undefined;
  }
  close() {
    this.closed = true;
    for (const piece of [...this.frame, ...this.pieces.values()]) for (const part of partsOf(piece)) part.dispose();
    this.pieces.clear();
    this.freeLayers();
    this.smooth?.dispose();
    this.over.geometry.dispose();
    this.over.material.dispose();
    this.renderer.dispose();
    // A page may only have so many of these, and the browser is slow to notice that one is done with.
    if (!this.renderer.getContext().isContextLost()) this.renderer.forceContextLoss();
  }
}

const partsOf = (piece: Piece) => piece.all.flatMap((mesh) => [mesh.geometry, mesh.material]);
const inUniforms = (from: Box, to: Box) => {
  const { scale, shift } = moved(from, to);
  return { uScale: scale as number[], uShift: shift as number[] };
};
