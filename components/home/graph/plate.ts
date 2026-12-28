// Draws the home page's graph on two canvases: all of it once on the lower one, and
// what is lit on the upper one. While something is lit the lower one is dimmed, which
// costs nothing to draw. It stands still, so nothing is drawn unless the pointer, the
// choice, the size or the theme has changed.
export type Data = { fields: string[]; chain: number[]; ideas: [name: string, field: number, x: number, y: number, needs: number[]][]; size: [number, number] };
type Palette = { ground: string; ink: string; faint: string; fields: string[]; brand: string };

/** The groups' colours of the app's graph (lib/schema/groups.ts), by field. */
const hues: Record<string, string> = {
  Foundations: "#73a7e9",
  "Number theory": "#a4c97c",
  "Discrete mathematics": "#a4c97c",
  Algebra: "#b49ae9",
  "Linear algebra": "#b49ae9",
  Analysis: "#ecae68",
  "Geometry and topology": "#62bbad",
  "Optimisation and learning": "#e07b77",
  "Probability and statistics": "#e695cb",
};
const mix = (hex: string, to: number, share: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + to * share).toString(16).padStart(2, "0")).join("");
export const hueOf = (field: string, light: boolean) => (light ? mix(hues[field], 0, 0.28) : hues[field]);

const FONT = '"Inter Variable", Inter, system-ui, sans-serif';
/** How long the chain takes to come down, and a change of what is lit, in ms. */
const [DOWN, TURN] = [2200, 160];

export function plate(canvas: HTMLCanvasElement, under: HTMLCanvasElement, data: Data, { still }: { still: boolean }) {
  const { ideas, chain, fields, size } = data;
  const ctx = canvas.getContext("2d")!;
  const over = ideas.map(() => 0);
  for (const [, , , , needs] of ideas) for (const d of needs) over[d]++;
  const radius = ideas.map((_, i) => 1.35 + 0.52 * Math.sqrt(over[i]));
  const lit = new Set(chain);
  let [w, h, dpr, k, left, top] = [1, 1, 1, 1, 0, 0];
  let palette: Palette;
  let hover: number | undefined, chosen: number | undefined;
  /** What is lit now, by how many steps it is below, and how clearly. */
  let shown: { of: number; depth: Map<number, number>; lines: { field: number; d: number; path: Path2D }[] } | undefined;
  let strength = 0;
  let down = still ? 1 : 0,
    began = 0,
    frame = 0,
    last = 0;

  const x = (i: number) => left + ideas[i][2] * k;
  const y = (i: number) => top + ideas[i][3] * k;
  const r = (i: number) => Math.max(1, radius[i] * Math.max(0.78, Math.min(1.2, k * 1.08)));

  /** Everything it rests on, down to the bottom. */
  function below(of: number) {
    const depth = new Map([[of, 0]]);
    for (const [i, d] of depth) for (const next of ideas[i][4]) if (!depth.has(next)) depth.set(next, d + 1);
    return depth;
  }
  /** With its lines gathered by colour and brightness, to be drawn at once. */
  function lightUp(of: number) {
    const depth = below(of);
    const lines = new Map<string, { field: number; d: number; path: Path2D }>();
    for (const [i, deep] of depth) {
      const [field, d] = [ideas[i][1], Math.min(deep, 5)];
      let group = lines.get(field + " " + d);
      if (!group) lines.set(field + " " + d, (group = { field, d, path: new Path2D() }));
      for (const next of ideas[i][4]) {
        group.path.moveTo(x(i), y(i));
        group.path.lineTo(x(next), y(next));
      }
    }
    return { of, depth, lines: [...lines.values()] };
  }
  function dot(c: CanvasRenderingContext2D, i: number, radius: number) {
    c.beginPath();
    c.arc(x(i), y(i), radius, 0, 2 * Math.PI);
    c.fill();
  }
  function ground() {
    under.width = canvas.width;
    under.height = canvas.height;
    const c = under.getContext("2d")!;
    c.scale(dpr, dpr);
    c.lineWidth = 0.75;
    ideas.forEach(([, field, , , needs], i) => {
      c.strokeStyle = palette.fields[field];
      for (const d of needs) {
        // A long line says little where it passes, so the longer the fainter.
        const far = Math.hypot(ideas[i][2] - ideas[d][2], ideas[i][3] - ideas[d][3]);
        c.globalAlpha = Math.max(0.07, Math.min(0.55, 22 / far));
        c.beginPath();
        c.moveTo(x(i), y(i));
        c.lineTo(x(d), y(d));
        c.stroke();
      }
    });
    ideas.forEach(([, field], i) => {
      c.globalAlpha = 1;
      c.fillStyle = palette.ground;
      dot(c, i, r(i) + 0.8);
      c.globalAlpha = 1;
      c.fillStyle = palette.fields[field];
      dot(c, i, r(i));
    });
    if (down === 1) line(c, 1);
  }
  /** A name with a little of the ground around it, so that it reads over lines. */
  function name(ctx: CanvasRenderingContext2D, text: string, at: number, px: number, py: number, weight = 450) {
    ctx.font = `${weight} ${at}px ${FONT}`;
    ctx.lineJoin = "round";
    ctx.strokeStyle = palette.ground;
    ctx.lineWidth = 5;
    ctx.strokeText(text, px, py);
    ctx.fillText(text, px, py);
  }
  const type = () => (w < 640 ? 12 : Math.max(12.5, Math.min(15, w / 105)));

  function line(c: CanvasRenderingContext2D, down: number) {
    const at = type();
    const came = down * (chain.length - 1);
    c.textBaseline = "middle";
    c.strokeStyle = palette.ink;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(x(chain[0]), y(chain[0]));
    for (let i = 1; i < chain.length && i - 1 < came; i++) {
      const part = Math.min(1, came - i + 1);
      const [a, b] = [chain[i - 1], chain[i]];
      c.lineTo(x(a) + (x(b) - x(a)) * part, y(a) + (y(b) - y(a)) * part);
    }
    c.stroke();
    chain.forEach((i, n) => {
      const here = Math.max(0, Math.min(1, (came - n) * 2 + 1));
      if (!here) return;
      c.globalAlpha = here;
      c.fillStyle = palette.ground;
      dot(c, i, 5.6);
      c.fillStyle = palette.ink;
      dot(c, i, 3.4);
      name(c, ideas[i][0], at, x(i) + 12, y(i) + 0.5);
    });
    c.globalAlpha = 1;
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = "middle";
    const at = type();
    under.style.opacity = String(1 - 0.75 * strength);
    if (down < 1) line(ctx, down);
    if (shown && strength > 0) {
      const { of, depth } = shown;
      for (const { field, d, path } of shown.lines) {
        ctx.globalAlpha = strength * Math.max(0.2, 0.95 - 0.16 * d);
        ctx.strokeStyle = palette.fields[field];
        ctx.lineWidth = d ? 1 : 1.5;
        ctx.stroke(path);
      }
      for (const [i, d] of depth) {
        ctx.globalAlpha = strength * Math.max(0.5, 1 - 0.1 * d);
        ctx.fillStyle = palette.fields[ideas[i][1]];
        dot(ctx, i, r(i) + (d < 2 ? 1 : 0.3));
      }
      // Its own name, and of what it rests on directly where there is room.
      const taken: [number, number, number, number][] = [];
      const put = (i: number, size: number, weight: number, color: string, must = false) => {
        ctx.font = `${weight} ${size}px ${FONT}`;
        const wide = ctx.measureText(ideas[i][0]).width;
        const right = x(i) + 12 + wide < w - 4;
        const box: [number, number, number, number] = [right ? x(i) + 12 : x(i) - 12 - wide, y(i) - size * 0.75, wide, size * 1.5];
        if (!must && taken.some(([a, b, c, d]) => box[0] < a + c + 8 && box[0] + box[2] + 8 > a && box[1] < b + d && box[1] + box[3] > b)) return;
        taken.push(box);
        ctx.globalAlpha = strength;
        ctx.fillStyle = color;
        name(ctx, ideas[i][0], size, box[0], y(i) + 0.5, weight);
      };
      put(of, at + 1.5, 600, palette.ink, true);
      for (const d of ideas[of][4]) put(d, at, 450, palette.ink);
    }
    if (chosen !== undefined && down === 1) {
      ctx.globalAlpha = hover === undefined || hover === chosen ? 1 : 0.4;
      ctx.strokeStyle = palette.brand;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x(chosen), y(chosen), Math.max(7.5, r(chosen) + 4), 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** What should be lit: what is pointed at, or a choice beside the chain. */
  const wanted = () => hover ?? (chosen !== undefined && !lit.has(chosen) ? chosen : undefined);
  function step(now: number) {
    frame = 0;
    const passed = Math.min(50, now - (last || now));
    last = now;
    if (began && down < 1) {
      down = Math.min(1, (now - began) / DOWN);
      // Whole, the line becomes a part of what stands still.
      if (down === 1) line(under.getContext("2d")!, 1);
    }
    const to = wanted();
    if (to !== undefined && shown?.of !== to) shown = lightUp(to);
    const goal = to === undefined ? 0 : 1;
    strength = still ? goal : strength + Math.sign(goal - strength) * Math.min(Math.abs(goal - strength), passed / TURN);
    draw();
    if (strength !== goal || (began && down < 1)) next();
    else last = 0;
  }
  const next = () => (frame ||= requestAnimationFrame(step));

  return {
    /** The size in CSS pixels. `whole`: all of it is in view; else as much as the chain's height leaves. */
    fit(width: number, height: number, whole: boolean) {
      [w, h, dpr] = [width, height, Math.min(2.5, devicePixelRatio || 1)];
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const pad = whole ? 8 : 14;
      k = whole ? Math.min((w - 2 * pad) / size[0], (h - 2 * pad) / size[1]) : (h - 2 * pad) / size[1];
      left = whole ? (w - size[0] * k) / 2 : w * 0.3 - ideas[chain[6]][2] * k;
      top = (h - size[1] * k) / 2;
      if (shown) shown = lightUp(shown.of);
      ground();
      draw();
    },
    paint(colors: Palette) {
      palette = colors;
      if (w > 1) ground(), draw();
    },
    /** The chain comes down, once. */
    begin() {
      if (began || still) return;
      began = performance.now();
      next();
    },
    /** The nearest idea within reach of a point. */
    at(px: number, py: number, reach: number) {
      let best: number | undefined,
        least = reach;
      for (let i = 0; i < ideas.length; i++) {
        const far = Math.hypot(x(i) - px, y(i) - py) - r(i) - (lit.has(i) ? 3 : 0);
        if (far < least) [best, least] = [i, far];
      }
      return best;
    },
    point(i?: number) {
      if (hover === i) return;
      hover = i;
      next();
    },
    choose(i?: number) {
      chosen = i;
      next();
    },
    colours: (light: boolean, style: CSSStyleDeclaration): Palette => ({
      ground: style.getPropertyValue("--background").trim(),
      ink: style.getPropertyValue("--foreground").trim(),
      faint: style.getPropertyValue("--faint").trim(),
      brand: style.getPropertyValue("--brand").trim(),
      fields: fields.map((f) => hueOf(f, light)),
    }),
    stop: () => cancelAnimationFrame(frame),
  };
}
