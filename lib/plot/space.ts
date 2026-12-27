// The view in 3D: what is in the box, seen from where the person has turned it.
// Everything that needs three.js is behind this file, so it is only loaded
// (with import()) when somebody first asks for 3D.
//
//   space-view.ts     where things are: camera, limits, numbers around the box
//   space-hand.ts     mouse, fingers and keys
//   space-stage.ts    drawing with three.js; space-shaders.ts are its shaders
//   space-find.ts     what is under the pointer
import { mix, rgb } from "@/lib/draw/palette";
import type { Built } from "./engine";
import type { Box } from "./solids";
import { find, labels } from "./space-find";
import { takeInHand } from "./space-hand";
import { Stage, type Paints } from "./space-stage";
import { around, eyeOf, type Edges, type Written } from "./space-view";
import type { Look, Plot, Settings } from "./state";

/** One thing to show, with the look of the row or column it is from, and the box it was made for. */
export type Shown = { row: string; look: Look; /** As in paint.ts. */ words?: string | string[]; built: Built; box: Box };
export type Scene = {
  things: readonly Shown[];
  box: Plot["box"];
  settings: Settings;
  /** The colour behind a name: "$red" to "#ff7b72". */
  paint: (name: string) => string;
  /** What covers the canvas at each edge, in pixels. The box is drawn in the middle of the rest. */
  covered: Edges;
};
export type Space = {
  /** What it is told last is what it shows. */
  show(scene: Scene): void;
  /** Holds so many times as much, softly. */
  zoom(by: number): void;
  /** Stops what is still turning or zooming by itself. */
  halt(): void;
  /** What is under the pointer, in the plot's own units. */
  at(clientX: number, clientY: number): { row: string; x: number; y: number; z: number } | undefined;
  close(): void;
};

type Size = { w: number; h: number };
const isLight = (hex: string) => (rgb(hex) ?? [0]).every((v) => v > 128);
const paintsOf = (paint: Scene["paint"], paper: string, pale = false): Paints => ({ ink: paint("$ink"), paper, pale, of: paint });
const visible = (scene: Scene) => scene.things.filter((t) => !t.look.hidden);
const FACE = 'Inter, system-ui, "Segoe UI", sans-serif';
const fonts = (of: Element) => {
  const family = getComputedStyle(of).fontFamily || FACE;
  return { number: `11px ${family}`, name: `500 13px ${family}`, label: `500 12px ${family}` };
};

/** Numbers and names, over what the stage has drawn. */
function write(context: CanvasRenderingContext2D, scene: Scene, size: Size, scale: number, paints: Paints, font: ReturnType<typeof fonts>) {
  const eye = eyeOf(scene.box, size, scene.covered, scene.settings.numbers);
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.textAlign = "center";
  context.textBaseline = "middle";
  const width = (kind: keyof typeof font) => (text: string) => ((context.font = font[kind]), context.measureText(text).width);
  const { texts, ticks } = around(eye, scene.box, scene.settings, (text, name) => width(name ? "name" : "number")(text));
  context.lineWidth = 1;
  context.strokeStyle = mix(paints.ink, paints.paper, 0.4);
  context.beginPath();
  for (const t of ticks) {
    context.moveTo(t.x, t.y);
    context.lineTo(t.toX, t.toY);
  }
  context.stroke();
  const put = (t: Written, color: string, face: string) => {
    context.font = face;
    context.fillStyle = color;
    if (!t.upwards) return context.fillText(t.text, t.x, t.y + 0.5);
    context.save();
    context.translate(t.x, t.y);
    context.rotate(-Math.PI / 2);
    context.fillText(t.text, 0, 0.5);
    context.restore();
  };
  for (const t of texts) put(t, mix(paints.ink, paints.paper, t.name ? 0.9 : 0.64), t.name ? font.name : font.number);
  // What somebody called a point or a curve, with some paper round it to be read over a surface.
  context.lineJoin = "round";
  context.lineWidth = 4;
  context.strokeStyle = paints.paper;
  for (const { color, ...t } of labels(eye, scene.box, visible(scene), width("label"), texts, scene.settings.clear)) {
    context.font = font.label;
    context.strokeText(t.text, t.x, t.y + 0.5);
    put(t, paints.of(color), font.label);
  }
}

/** Where one frame after the other takes so long, turning stutters: then it is drawn coarser while it moves. In milliseconds. */
const LONG = 45;
/** Without anything new for so long, it has come to rest and is drawn sharp again. */
const REST = 160;

/** When to try again after the browser took the drawing away, in milliseconds, while the page is seen. */
const AGAIN = [50, 500, 1500, 3000];
/** Taken away so often within a minute, it isn't tried again: it may be this drawing that does it. */
const OFTEN = 3;

/** The live view on a canvas. Throws where the browser has no WebGL. */
export function openSpace(
  /** Has the numbers, and takes what is done by hand. The surfaces are on another canvas, put right behind it. */
  canvas: HTMLCanvasElement,
  on: {
    /** Turned or zoomed by the person: at most once a frame, and with `done` when they let go. */
    box(box: Plot["box"], done: boolean): void;
    /** The browser took the drawing away and couldn't bring it back. */
    lost(): void;
  },
): Space {
  let stage: Stage | undefined = new Stage(document.createElement("canvas"));
  const context = canvas.getContext("2d")!;
  const before = { position: canvas.style.position, background: canvas.style.background };
  if (getComputedStyle(canvas).position === "static") canvas.style.position = "relative";
  canvas.style.background = "transparent";
  let scene: Scene | undefined;
  let font = fonts(canvas);
  let frame = 0;
  const size = (): Size => ({ w: canvas.clientWidth, h: canvas.clientHeight });
  const soon = () => (frame ||= requestAnimationFrame(draw));

  /** How sharp it is while it moves: 1 is as sharp as the screen. */
  let share = 1;
  let moving = false;
  let long = 0;
  let measuring = false;
  let frames = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const measure = () => {
    if (measuring || !moving) return;
    measuring = true;
    const at = frames;
    stage?.finished((took) => {
      measuring = false;
      long = took > LONG ? long + 1 : Math.max(0, long - 0.25);
      if (long >= 3 && share > 0.5) [share, long] = [share - 0.25, 0];
      if (frames !== at) return measure();
      if (share < 1)
        resting = setTimeout(() => {
          moving = false;
          // Something else may have kept the computer busy, so the next turn starts a little sharper.
          share += 0.25;
          soon();
        }, REST);
    });
  };
  function draw() {
    frame = 0;
    const { w, h } = size();
    if (!scene || !w || !h || !stage) return;
    const dots = window.devicePixelRatio || 1;
    Object.assign(stage.canvas.style, { left: canvas.offsetLeft + "px", top: canvas.offsetTop + "px", width: w + "px", height: h + "px" });
    const [across, down] = [Math.round(w * dots), Math.round(h * dots)];
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    const { box, settings, covered } = scene;
    const paper = scene.paint("$surface");
    const paints = paintsOf(scene.paint, paper, isLight(paper));
    stage.draw(visible(scene), { eye: eyeOf(box, { w, h }, covered, settings.numbers), box, settings, paints }, dots * (moving ? share : 1));
    frames++;
    measure();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, across, down);
    write(context, scene, { w, h }, dots, paints, font);
  }

  // The browser may take the drawing away: a driver that starts again, too many of them, a phone
  // that wants its memory back. Then there is a new one, on a new canvas.
  const losses: number[] = [];
  let tries = 0;
  let trying: ReturnType<typeof setTimeout> | undefined;
  const behind = ({ canvas: back }: Stage) => {
    back.setAttribute("aria-hidden", "true");
    Object.assign(back.style, { position: "absolute", pointerEvents: "none" });
    back.addEventListener("webglcontextlost", lost);
    canvas.before(back);
  };
  const drop = () => {
    stage?.canvas.removeEventListener("webglcontextlost", lost);
    stage?.close();
    stage?.canvas.remove();
    stage = undefined;
    measuring = false;
  };
  function lost() {
    drop();
    losses.push(Date.now());
    tries = losses.filter((at) => at > Date.now() - 60_000).length > OFTEN ? AGAIN.length : 0;
    later();
  }
  const later = () => {
    clearTimeout(trying);
    if (stage || document.hidden || tries > AGAIN.length) return;
    if (tries++ === AGAIN.length) return on.lost();
    trying = setTimeout(() => {
      try {
        stage = new Stage(document.createElement("canvas"));
      } catch {
        return later();
      }
      behind(stage);
      soon();
    }, AGAIN[tries - 1]);
  };
  behind(stage);
  document.addEventListener("visibilitychange", later);
  const resized = new ResizeObserver(soon);
  try {
    // Also when only the sharpness changes, as when the window goes to another screen.
    resized.observe(canvas, { box: "device-pixel-content-box" });
  } catch {
    // Safari doesn't know that one.
    resized.observe(canvas);
  }
  const loaded = () => ((font = fonts(canvas)), soon());
  document.fonts.addEventListener("loadingdone", loaded);
  let hand: ReturnType<typeof takeInHand> | undefined;
  /** How far out most of what is held is, on the screen. */
  const radius = () => {
    const eye = eyeOf(scene!.box, size(), scene!.covered, scene!.settings.numbers);
    return (eye.unit * eye.away) / 7;
  };

  return {
    show(next) {
      scene = next;
      hand ??= takeInHand(canvas, next.box, { box: on.box, radius });
      hand.follow(next.box);
      moving = true;
      clearTimeout(resting);
      soon();
    },
    zoom: (by) => hand?.zoom(by),
    halt: () => hand?.halt(),
    at(clientX, clientY) {
      if (!scene) return;
      const { left, top } = canvas.getBoundingClientRect();
      const hit = find(eyeOf(scene.box, size(), scene.covered, scene.settings.numbers), scene.box, visible(scene), clientX - left, clientY - top, !!scene.settings.clear);
      return hit && { row: hit.row, x: hit.x, y: hit.y, z: hit.z };
    },
    close() {
      cancelAnimationFrame(frame);
      clearTimeout(trying);
      clearTimeout(resting);
      hand?.close();
      resized.disconnect();
      document.fonts.removeEventListener("loadingdone", loaded);
      document.removeEventListener("visibilitychange", later);
      drop();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, canvas.width, canvas.height);
      Object.assign(canvas.style, before);
      scene = undefined;
    },
  };
}

const [WHITE, BLACK] = ["#ffffff", "#000000"];
/**
 * The same view as a picture on white paper, for what is sent. `paint` has to give the light
 * colours; it is only asked before this returns, so withColors() around the call is enough.
 */
export async function spacePicture(scene: Scene, { w, h, scale }: { w: number; h: number; scale: number }): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width: Math.round(w * scale), height: Math.round(h * scale) });
  const context = canvas.getContext("2d")!;
  const paints = paintsOf(scene.paint, WHITE);
  const { box, settings, covered } = scene;
  const view = { eye: eyeOf(box, { w, h }, covered, settings.numbers), box, settings, paints };
  const things = visible(scene);
  const stage = new Stage(document.createElement("canvas"));
  try {
    if (settings.clear || things.some((t) => t.look.opacity)) {
      // Orange seen through blue is a brown, which would be taken for the brown of the list. So all of it
      // is drawn in black, which gives how much there is at each place, and then given one colour there.
      stage.draw(things, { ...view, paints: { ...paints, ink: BLACK, of: () => BLACK } }, scale);
      context.drawImage(stage.canvas, 0, 0);
      stage.hues(things, view, scale);
      context.globalCompositeOperation = "screen";
      context.drawImage(stage.canvas, 0, 0);
      context.globalCompositeOperation = "source-over";
    } else {
      stage.draw(things, view, scale);
      context.drawImage(stage.canvas, 0, 0);
    }
  } finally {
    stage.close();
  }
  write(context, scene, { w, h }, scale, paints, fonts(document.body));
  return canvas;
}
