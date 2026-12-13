// The event contains note keys only. Only paint links in the visible graph,
// even when a trace was requested before changing depth or filters.
export type TraceRequest = { root: string; paths: string[][]; color: string };
type Point = { x: number; y: number; r: number };
type Segment = { a: string; b: string; start: number };
const unit = (t: number) => Math.max(0, Math.min(1, t));

export function graphTrace(
  canvas: HTMLCanvasElement,
  reduced: MediaQueryList,
  schedule: () => void,
  resolve: (key: string) => Point | undefined,
  pairs: () => readonly [string, string][],
) {
  let route: TraceRequest | undefined,
    segments: Segment[] = [],
    started = 0,
    timer = 0;
  function finish() {
    route = undefined;
    segments = [];
    window.clearTimeout(timer);
    delete canvas.dataset.tracing;
  }
  function rebuild() {
    if (!route) return;
    if (!resolve(route.root)) {
      finish();
      return;
    }
    const adjacent = new Map<string, Set<string>>();
    for (const [a, b] of pairs()) {
      if (!adjacent.has(a)) adjacent.set(a, new Set());
      if (!adjacent.has(b)) adjacent.set(b, new Set());
      adjacent.get(a)!.add(b);
      adjacent.get(b)!.add(a);
    }
    const list = route.paths
      .filter((p) => Array.isArray(p) && p[0] === route!.root)
      .slice(0, 24);
    const observed = new Map<string, Segment>();
    for (const [index, path] of list.entries()) {
      // Share the trunk, then rapidly fan out along successive hops.
      let start = (index * 0.48) / Math.max(1, list.length - 1);
      for (let i = 1; i < path.length && i <= 6; i++) {
        const a = path[i - 1],
          b = path[i];
        if (!adjacent.get(a)?.has(b) || !resolve(b)) break;
        const key = JSON.stringify([a, b]);
        if (!observed.has(key)) observed.set(key, { a, b, start });
        start += 0.18;
      }
    }
    segments = [...observed.values()];
  }
  function receive(event: Event) {
    finish();
    schedule();
    const data = (event as CustomEvent<TraceRequest>).detail;
    if (
      !data?.root ||
      !Array.isArray(data.paths) ||
      !canvas.clientWidth ||
      !canvas.clientHeight
    )
      return;
    route = data;
    started = performance.now();
    rebuild();
    if (!route) return;
    canvas.dataset.tracing = "true";
    timer = window.setTimeout(() => {
      finish();
      schedule();
    }, 2450);
  }
  function paint(ctx: CanvasRenderingContext2D) {
    if (!route) return;
    const root = resolve(route.root);
    const age = (performance.now() - started) / 1000;
    if (!root || age >= 2.4 || !canvas.clientWidth || !canvas.clientHeight) {
      finish();
      return;
    }
    const still = reduced.matches;
    if (!still) schedule();
    const light = document.body.classList.contains("theme-light");
    const ink = /^#[0-9a-f]{6}$/i.test(route.color) ? route.color : "#1085fb";
    const [red, green, blue] = [1, 3, 5].map((i) =>
      parseInt(ink.slice(i, i + 2), 16),
    );
    const brightness = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    const outline = light ? brightness > 185 : brightness < 65;
    const border = light ? "#252528" : "#e8e8ec";
    // One monotonic sweep, then a single fade for the entire connected set.
    const fade = still ? 1 : unit(age / 0.15) * unit((2.4 - age) / 0.66);
    if (!fade) return;
    const hits = new Map<string, number>();
    const heat = (key: string, power: number) =>
      hits.set(key, Math.max(power, hits.get(key) ?? 0));
    heat(route.root, 1);
    ctx.save();
    ctx.lineCap = "round";
    for (const { a, b, start } of segments) {
      const from = resolve(a),
        to = resolve(b);
      if (!from || !to) continue;
      const elapsed = age - start;
      const strength = still ? 1 : unit(elapsed / 0.13);
      if (!strength) continue;
      const dx = to.x - from.x,
        dy = to.y - from.y,
        d = Math.hypot(dx, dy);
      if (d < 0.5) continue;
      const ux = dx / d,
        uy = dy / d;
      const progress = still ? 1 : unit(elapsed / 0.18);
      heat(a, strength);
      if (progress === 1) heat(b, still ? 1 : unit((elapsed - 0.18) / 0.14));
      const reach = d * progress - (to.r + 1) * progress;
      if (reach <= from.r) continue;
      const endX = from.x + ux * reach,
        endY = from.y + uy * reach;
      const width =
        (0.7 + 1.65 * strength) *
        Math.min(1.46, Math.max(0.8, (from.r + to.r) / 14));
      ctx.beginPath();
      ctx.moveTo(from.x + ux * from.r, from.y + uy * from.r);
      ctx.lineTo(endX, endY);
      ctx.strokeStyle = ink;
      ctx.globalAlpha = fade * 0.095 * strength;
      ctx.lineWidth = width + 5;
      ctx.stroke();
      ctx.globalAlpha = fade * (0.24 + 0.76 * strength);
      ctx.lineWidth = width;
      if (outline) {
        ctx.strokeStyle = border;
        ctx.lineWidth = width + 1.5;
        ctx.stroke();
        ctx.lineWidth = width;
      }
      ctx.strokeStyle = ink;
      ctx.stroke();
      const tip = Math.min((reach - from.r) * 0.38, 3.6 + width * 1.6);
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(
        endX - tip * ux - tip * 0.47 * uy,
        endY - tip * uy + tip * 0.47 * ux,
      );
      ctx.lineTo(
        endX - tip * ux + tip * 0.47 * uy,
        endY - tip * uy - tip * 0.47 * ux,
      );
      ctx.closePath();
      ctx.fillStyle = ink;
      ctx.fill();
    }
    for (const [key, power] of hits) {
      const p = resolve(key);
      if (!p) continue;
      const r = Math.max(p.r, 2) * (1 + 0.09 * power * fade);
      const extent = 1.85 * r + 5 * power;
      const glow = ctx.createRadialGradient(
        p.x,
        p.y,
        r * 0.8,
        p.x,
        p.y,
        extent,
      );
      glow.addColorStop(0, ink);
      glow.addColorStop(0.36, ink + "66");
      glow.addColorStop(1, ink + "00");
      ctx.fillStyle = glow;
      ctx.globalAlpha = fade * power * 0.48;
      ctx.fillRect(p.x - extent, p.y - extent, 2 * extent, 2 * extent);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.globalAlpha = fade * power;
      ctx.fillStyle = ink;
      ctx.fill();
      if (outline) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  window.addEventListener("slate:trace", receive);
  reduced.addEventListener("change", schedule);
  return {
    paint,
    rebuild,
    dispose() {
      finish();
      window.removeEventListener("slate:trace", receive);
      reduced.removeEventListener("change", schedule);
    },
  };
}
