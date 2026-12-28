// Graphs for the graph view's tests, what its canvas draws, and a clock that
// runs its motion frame by frame.
import { expect } from "@playwright/test";

declare global {
  // What spy() and steady() leave on the page.
  interface Window {
    history60: any[];
    samples: any[];
    feel: any;
  }
}

// Graphs ---------------------------------------------------------------------
export const day = Date.parse("2026-12-01T00:00:00Z");
export const id = (name) => "n_" + name.replace(/\W/g, "").padEnd(12, "0");
export const node = (name, i = 0, source = "one") => ({
  id: id(name),
  name,
  statement: name + ", stated in full.",
  aliases: [],
  createdAt: new Date(day + i * 60000).toISOString(),
  provenance: [{ source: "src:" + source }],
});
/** "A > B" is a chain from A to B; "A + B > C" needs both premises. */
export const chain = (text) => {
  const [from, to] = text.split(" > ");
  return {
    id: "arg_" + text.replace(/\W/g, ""),
    premises: from.split(" + ").map(id),
    conclusion: id(to),
    createdAt: new Date(day).toISOString(),
    provenance: [],
  };
};
export const graph = (names: string[], chains: string[], source?: (i: number) => string) => ({
  nodes: names.map((n, i) => node(n, i, source?.(i))),
  chains: chains.map(chain),
  sources: ["one", "two"].map((s) => ({
    id: s,
    name: "Source " + s,
    path: s + ".md",
    chars: 9,
    importedAt: new Date(day).toISOString(),
    status: "done",
  })),
  jobs: [],
});
export const small = () => graph(["Hub", "Ay", "Bee", "Sea"], ["Hub > Ay", "Hub > Bee", "Ay > Sea"]);

// What the canvas draws -------------------------------------------------------
/** Records what each frame draws, while real pointer events drive the page. */
export function spy() {
  const proto = CanvasRenderingContext2D.prototype;
  const close = Path2D.prototype.closePath;
  Path2D.prototype.closePath = function () {
    this.tips = (this.tips || 0) + 1;
    return close.call(this);
  };
  window.history60 = [];
  for (const method of ["clearRect", "arc", "fillText", "drawImage", "stroke", "fill"]) {
    const original = proto[method];
    proto[method] = function (this: any, ...args: any[]) {
      const el = this.canvas;
      if (method === "fillText") {
        el.label = (el.label ? el.label + " " : "") + args[0];
        el.font = this.font;
      }
      if ("nodes" in el.dataset) {
        if (method === "clearRect") {
          el.trace = {
            time: performance.now(),
            dots: [],
            rings: [],
            lines: [],
            labels: [],
            /** The groups' names, and whatever else is filled that is no dot. */
            names: [],
            tints: [],
            tips: 0,
            tipColors: [],
          };
          window.history60.push(el.trace);
        }
        const alpha = this.globalAlpha;
        if (method === "fillText") el.trace.names.push({ text: args[0], x: args[1], y: args[2], alpha, width: this.measureText(args[0]).width });
        if (method === "fill" && !args[0] && !el.trace.arc) el.trace.tints.push({ color: this.fillStyle, alpha });
        if (method === "fill") {
          if (args[0]) {
            el.trace.tips += args[0].tips || 0;
            if (args[0].tips) el.trace.tipColors.push(this.fillStyle);
          } else if (el.trace.arc)
            el.trace.dots.push({
              ...el.trace.arc,
              alpha,
              color: this.fillStyle,
            });
          el.trace.arc = undefined;
        }
        if (method === "arc") el.trace.arc = { x: args[0], y: args[1], r: args[2] };
        // Around a dot: it was never tested, or it stands out.
        if (method === "stroke" && !args[0] && el.trace.arc)
          el.trace.rings.push({ ...el.trace.arc, alpha, color: this.strokeStyle, width: this.lineWidth });
        if (method === "stroke" && args[0])
          el.trace.lines.push({
            alpha,
            color: this.strokeStyle,
            width: this.lineWidth,
          });
        if (method === "drawImage") {
          const [image, x, y, w, h] = args;
          el.trace.labels.push({
            name: image.label,
            x: x + w / 2,
            y,
            w,
            h,
            alpha,
            scale: (w / image.width) * 2,
            font: image.font,
          });
        }
      }
      return original.apply(this, args);
    };
  }
}
/** The dot above a label. */
export function locate(frame, name) {
  const label = frame.labels.find((l) => l.name === name);
  expect(label, name + " has a label").toBeTruthy();
  const dot = frame.dots.filter((d) => Math.abs(d.x - label.x) < 0.1 && d.y < label.y).sort((a, b) => b.y - a.y)[0];
  expect(dot, name + " has a dot").toBeTruthy();
  return dot;
}
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const big = (dots) => dots.filter((d) => d.r >= 7.9);

/**
 * Frames run only when asked, 60 to the second on the page's clock, so the same
 * input always gives the same motion. A frame ends once the worker has answered.
 */
export function steady() {
  let queue = [],
    next = 0,
    now = 1000,
    waiting = 0;
  window.requestAnimationFrame = (f) => (queue.push([++next, f]), next);
  window.cancelAnimationFrame = (id) => (queue = queue.filter((q) => q[0] !== id));
  performance.now = () => now;
  Element.prototype.setPointerCapture = () => {};
  if (window.Worker)
    window.Worker = class extends Worker {
      constructor(...args: any[]) {
        super(...(args as [any]));
        this.addEventListener("message", () => waiting--);
      }
      postMessage(message, transfer) {
        if (message.type === "start" || message.type === "tick") waiting++;
        super.postMessage(message, transfer);
      }
    };
  const el = (): any => document.querySelector("canvas[data-nodes]");
  window.feel = {
    async frames(n = 1) {
      for (let i = 0; i < n; i++) {
        now += 1000 / 60;
        const run = queue;
        queue = [];
        for (const [, f] of run) f(now);
        do await new Promise((r) => setTimeout(r, 0));
        while (waiting > 0);
      }
    },
    pointer(type, x, y, buttons = 1) {
      const box = el().getBoundingClientRect();
      const e = new PointerEvent(type, {
        pointerId: 1,
        pointerType: "mouse",
        button: type === "pointermove" ? -1 : 0,
        buttons,
        clientX: box.x + x,
        clientY: box.y + y,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(e, "timeStamp", { value: now });
      el().dispatchEvent(e);
    },
    wheel(x, y, deltaY) {
      const box = el().getBoundingClientRect();
      const at = { clientX: box.x + x, clientY: box.y + y };
      el().dispatchEvent(
        new WheelEvent("wheel", {
          ...at,
          deltaY,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    /** What the last frame drew, without the ring of the one in focus. */
    seen() {
      const { dots, labels } = el().trace;
      const same = (a, b) => a.x === b.x && a.y === b.y;
      return {
        dots: dots.filter((d, i) => !dots.slice(Math.max(0, i - 2), i).some((e) => same(d, e))),
        labels,
      };
    },
  };
}
/** Drags the first dot 180px right and 90px down over half a second, holds it, and lets go. */
export const scriptedDrag = (page) =>
  page.evaluate(async () => {
    const { frames, pointer, seen } = window.feel;
    const at = seen().dots[0];
    const track = [];
    const step = async () => {
      await frames();
      track.push(seen());
    };
    pointer("pointermove", at.x, at.y, 0);
    await frames(50);
    pointer("pointerdown", at.x, at.y);
    await step();
    for (let i = 1; i <= 40; i++) {
      pointer("pointermove", at.x + Math.min(i, 30) * 6, at.y + Math.min(i, 30) * 3);
      await step();
    }
    pointer("pointerup", at.x + 180, at.y + 90, 0);
    for (let i = 0; i < 120; i++) await step();
    pointer("pointermove", 3, 300, 0);
    return track;
  });

/**
 * Runs the page's clock until the graph stops moving (needs `clock` in open).
 * A large graph's worker answers in real time, so frames go in short bursts.
 */
export async function atRest(page, canvas) {
  const burst = page.workers().length ? 34 : 500;
  let last;
  let same = 0;
  for (let i = 0; i < 400; i++) {
    const next = await canvas.evaluate((c) => {
      const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      let sum = 0;
      for (let k = 0; k < data.length; k += 4) sum = (sum * 31 + data[k] + data[k + 1] * 3 + data[k + 3]) | 0;
      return sum;
    });
    same = next === last ? same + 1 : 0;
    if (same >= (burst < 100 ? 3 : 1)) return;
    last = next;
    for (let k = 0; k < (burst < 100 ? 8 : 1); k++) await page.clock.runFor(burst);
  }
  throw Error("The graph never came to rest");
}
/** A point on the canvas inside a drawn proposition, tested or not. Nothing else there is grey without a hue. */
export async function nodePoint(canvas) {
  return canvas.evaluate((c) => {
    const ctx = c.getContext("2d");
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const at = (x, y) => (y * width + x) * 4;
    const same = (i, j) =>
      data[i] === data[j] && data[i + 1] === data[j + 1] && data[i + 2] === data[j + 2] && data[j + 3] === 255;
    const ratio = c.width / c.clientWidth;
    const step = Math.max(1, Math.round(ratio));
    for (let y = 4; y < height - 4; y += step)
      for (let x = 4; x < width - 4; x += step) {
        const i = at(x, y);
        const levels = [data[i], data[i + 1], data[i + 2]];
        if (data[i + 3] !== 255 || Math.max(...levels) - Math.min(...levels) > 2) continue;
        const d = Math.round(3 * ratio);
        const box = c.getBoundingClientRect();
        if (document.elementFromPoint(box.x + x / ratio, box.y + y / ratio) !== c) continue;
        if ([at(x - d, y), at(x + d, y), at(x, y - d), at(x, y + d)].every((j) => same(i, j)))
          return { x: x / ratio, y: y / ratio };
      }
    return null;
  });
}

// Where the original graph (Graph.tsx at 42f521e) put these nodes, relative to
// where Alpha began, that many frames into the scripted drag; let go after 40.
export const original = {
  names: ["Alpha", "Beta", "Delta", "Epsilon", "Eta", "Gamma", "Theta", "Zeta"],
  chains: ["Beta > Alpha", "Delta > Alpha", "Epsilon > Beta", "Eta > Epsilon", "Gamma > Delta", "Theta > Gamma"],
  drag: {
    3: [
      [18, 9],
      [-241.8, 57],
      [-187.9, -169],
      [-2.8, 122.6],
      [-191, -50.7],
      [52.8, -108.9],
      [-124.1, 78.5],
      [-70.2, -118.1],
    ],
    6: [
      [36, 18],
      [-242.1, 54.4],
      [-186.1, -168.4],
      [-4.1, 125.7],
      [-192, -51.3],
      [53.9, -107.2],
      [-125.7, 80.2],
      [-69.4, -116.6],
    ],
    15: [
      [90, 45],
      [-235.5, 50.5],
      [-167.8, -166.9],
      [-9.9, 124],
      [-192, -54.4],
      [56.8, -99.6],
      [-123, 83.3],
      [-64.1, -107.5],
    ],
    30: [
      [180, 90],
      [-209.5, 43.6],
      [-124.9, -156.6],
      [6.3, 97.9],
      [-203.8, -69.5],
      [74.2, -79.4],
      [-112.6, 99.8],
      [-46.1, -71.9],
    ],
    40: [
      [180, 90],
      [-191.5, 35.5],
      [-108.1, -148],
      [16.2, 78.2],
      [-204.9, -79.1],
      [82.3, -68.7],
      [-107.7, 114.5],
      [-48.6, -47.8],
    ],
    70: [
      [34.4, 14.8],
      [-239.3, 32.2],
      [-139.7, -182.9],
      [-17.7, 120.9],
      [-194.7, -77.2],
      [64.7, -99.5],
      [-129.5, 79],
      [-74.5, -56.9],
    ],
    160: [
      [9.5, 14],
      [-246.8, 33.9],
      [-150.9, -184.2],
      [-27.8, 127.9],
      [-186.6, -69.8],
      [63.1, -93.3],
      [-131.9, 68.3],
      [-66.3, -79],
    ],
  },
  // Radius after wheeling in at frame 0 and back out at frame 60.
  zoom: { 0: 9.74, 3: 10.67, 10: 11.59, 30: 12, 59: 12, 63: 9.7, 80: 8.12 },
  // How far a flick carried the graph; the button goes up after frame 5.
  pan: { 5: 45, 8: 69.3, 15: 101.4, 30: 122, 65: 125.5 },
  // Opacity of what isn't next to the pointer.
  fade: { 0: 0.783, 3: 0.625, 8: 0.451, 15: 0.32, 30: 0.225 },
};
