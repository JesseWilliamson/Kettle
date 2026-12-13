export type Point = { x: number; y: number };
export type Rect = Point & { width: number; height: number };
export type Node = Rect & {
  id: string;
  type: string;
  color?: string;
  text?: string;
  file?: string;
  subpath?: string;
  url?: string;
  label?: string;
  background?: string;
  backgroundStyle?: "cover" | "ratio" | "repeat";
};
export type Side = "top" | "right" | "bottom" | "left";
export type Edge = {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: Side;
  toSide?: Side;
  fromEnd?: string;
  toEnd?: string;
  color?: string;
  label?: string;
};
export type Canvas = { nodes: Node[]; edges: Edge[] };
export const directions: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
export function bounds(ns: Rect[]) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const n of ns) {
    x = Math.min(x, n.x);
    y = Math.min(y, n.y);
    right = Math.max(right, n.x + n.width);
    bottom = Math.max(bottom, n.y + n.height);
  }
  return { x, y, width: right - x, height: bottom - y };
}
export const contains = (a: Rect, b: Rect) =>
  b.x >= a.x &&
  b.y >= a.y &&
  b.x + b.width <= a.x + a.width &&
  b.y + b.height <= a.y + a.height;
export function withContents(doc: Canvas, selected: string[]) {
  const ids = new Set(selected),
    groups = doc.nodes.filter((n) => n.type === "group" && ids.has(n.id));
  return doc.nodes
    .filter((n) => ids.has(n.id) || groups.some((g) => contains(g, n)))
    .map((n) => n.id);
}
export function subset(doc: Canvas, selected: string[]) {
  const ids = new Set(withContents(doc, selected));
  return {
    nodes: doc.nodes.filter((n) => ids.has(n.id)),
    edges: doc.edges.filter((e) => ids.has(e.fromNode) && ids.has(e.toNode)),
  };
}
export const unique = () =>
  crypto.randomUUID().replaceAll("-", "").slice(0, 16);
export function replicate(doc: Canvas, set: Canvas, delta: Point) {
  const ids = new Map(set.nodes.map((n) => [n.id, unique()]));
  const ns = set.nodes.map((n) => ({
    ...n,
    id: ids.get(n.id)!,
    x: Math.round(n.x + delta.x),
    y: Math.round(n.y + delta.y),
  }));
  const edges = set.edges
    .filter((e) => ids.has(e.fromNode) && ids.has(e.toNode))
    .map((e) => ({
      ...e,
      id: unique(),
      fromNode: ids.get(e.fromNode)!,
      toNode: ids.get(e.toNode)!,
    }));
  return {
    next: {
      ...doc,
      nodes: [...doc.nodes, ...ns],
      edges: [...doc.edges, ...edges],
    },
    ids: ns.map((n) => n.id),
  };
}
export const layouts = [
  "Align left",
  "Align center",
  "Align right",
  "Align top",
  "Align middle",
  "Align bottom",
  "Arrange in a row",
  "Arrange in a column",
  "Arrange in a grid",
  "Distribute horizontal spacing",
  "Distribute vertical spacing",
  "Justify horizontally",
  "Justify vertically",
] as const;
export function layout(
  doc: Canvas,
  chosen: Node[],
  mode: (typeof layouts)[number],
) {
  const frame =
    chosen.length === 1 && chosen[0].type === "group" ? chosen[0] : null;
  if (frame)
    chosen = doc.nodes.filter((n) => n !== frame && contains(frame, n));
  const groups = chosen.filter((n) => n.type === "group");
  const placed = chosen.filter(
    (n) =>
      !groups.some(
        (g) =>
          g !== n && contains(g, n) && g.width * g.height > n.width * n.height,
      ),
  );
  if (
    !placed.length ||
    (placed.length < 2 && (!frame || mode.startsWith("Distribute")))
  )
    return doc;
  const insetX = frame
      ? Math.min(
          20,
          Math.max(
            0,
            (frame.width - Math.max(...placed.map((n) => n.width))) / 2,
          ),
        )
      : 0,
    insetY = frame
      ? Math.min(
          20,
          Math.max(
            0,
            (frame.height - Math.max(...placed.map((n) => n.height))) / 2,
          ),
        )
      : 0;
  const b = frame
      ? {
          x: frame.x + insetX,
          y: frame.y + insetY,
          width: frame.width - 2 * insetX,
          height: frame.height - 2 * insetY,
        }
      : bounds(placed),
    gap = 40,
    patch = new Map<string, Node>();
  const byX = () => [...placed].sort((a, b) => a.x - b.x || a.y - b.y),
    byY = () => [...placed].sort((a, b) => a.y - b.y || a.x - b.x);
  function place(n: Node, d: Partial<Rect>) {
    const next = { ...n, ...d };
    next.x = Math.round(next.x);
    next.y = Math.round(next.y);
    patch.set(n.id, next);
  }
  if (mode.startsWith("Distribute")) {
    const h = mode.includes("horizontal"),
      axis = h ? "x" : "y",
      dim = h ? "width" : "height",
      sorted = h ? byX() : byY();
    const spacing =
      (b[dim] - sorted.reduce((sum, n) => sum + n[dim], 0)) /
      (sorted.length - 1);
    let pos = b[axis];
    for (const n of sorted) {
      place(n, { [axis]: pos });
      pos += n[dim] + spacing;
    }
  } else if (mode.startsWith("Arrange")) {
    const cols = mode.endsWith("row")
      ? placed.length
      : mode.endsWith("column")
        ? 1
        : Math.ceil(Math.sqrt(placed.length));
    let y = b.y,
      x = b.x,
      rowHeight = 0;
    const sorted = cols === placed.length ? byX() : byY();
    const sizes = Array(cols).fill(0);
    sorted.forEach(
      (n, i) => (sizes[i % cols] = Math.max(sizes[i % cols], n.width)),
    );
    sorted.forEach((n, i) => {
      if (i && i % cols === 0) {
        x = b.x;
        y += rowHeight + gap;
        rowHeight = 0;
      }
      place(n, { x, y });
      x += sizes[i % cols] + gap;
      rowHeight = Math.max(rowHeight, n.height);
    });
  } else
    for (const n of placed) {
      switch (mode) {
        case "Align left":
          place(n, { x: b.x });
          break;
        case "Align center":
          place(n, { x: b.x + (b.width - n.width) / 2 });
          break;
        case "Align right":
          place(n, { x: b.x + b.width - n.width });
          break;
        case "Align top":
          place(n, { y: b.y });
          break;
        case "Align middle":
          place(n, { y: b.y + (b.height - n.height) / 2 });
          break;
        case "Align bottom":
          place(n, { y: b.y + b.height - n.height });
          break;
        case "Justify horizontally":
          place(n, { x: b.x, width: b.width });
          break;
        case "Justify vertically":
          place(n, { y: b.y, height: b.height });
          break;
      }
    }
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (patch.has(n.id)) return patch.get(n.id)!;
      const group = groups.find((g) => patch.has(g.id) && contains(g, n));
      if (!group) return n;
      const moved = patch.get(group.id)!;
      return { ...n, x: n.x + moved.x - group.x, y: n.y + moved.y - group.y };
    }),
  };
}
export type Guides = { x?: number; y?: number };
export type Snap = { grid: boolean; objects: boolean };
export function snap(
  box: Rect,
  other: Rect[],
  dx: number,
  dy: number,
  handle: string | undefined,
  z: number,
  settings: Snap,
) {
  const guides: Guides = {};
  function snapAxis(axis: "x" | "y", delta: number) {
    const horizontal = axis === "x",
      dimension = horizontal ? "width" : "height",
      low = horizontal ? "w" : "n",
      high = horizontal ? "e" : "s";
    if (handle && !handle.includes(low) && !handle.includes(high)) return 0;
    const offsets = handle ? [handle.includes(low) ? 0 : 1] : [0, 0.5, 1];
    let best = 7 / z,
      correction = 0;
    if (settings.objects)
      for (const n of other) {
        for (const f of offsets)
          for (const k of [0, 0.5, 1]) {
            const anchor = n[axis] + n[dimension] * k,
              dist = anchor - (box[axis] + box[dimension] * f + delta);
            if (Math.abs(dist) < best) {
              guides[axis] = anchor;
              correction = dist;
              best = Math.abs(dist);
            }
          }
      }
    if (guides[axis] == null && settings.grid) {
      const edge = box[axis] + box[dimension] * offsets[0] + delta;
      correction = Math.round(edge / 24) * 24 - edge;
    }
    return Math.round(delta + correction);
  }
  return { dx: snapAxis("x", dx), dy: snapAxis("y", dy), guides };
}
export function resize(
  n: Node,
  handle: string,
  dx: number,
  dy: number,
  ratio: boolean,
) {
  const west = handle.includes("w"),
    north = handle.includes("n");
  let width = Math.max(
      96,
      n.width + (!/[we]/.test(handle) ? 0 : west ? -dx : dx),
    ),
    height = Math.max(
      64,
      n.height + (!/[ns]/.test(handle) ? 0 : north ? -dy : dy),
    );
  if (ratio) {
    const a = width / n.width,
      b = height / n.height;
    const scale = Math.max(
      96 / n.width,
      64 / n.height,
      Math.abs(a - 1) > Math.abs(b - 1) ? a : b,
    );
    width = Math.round(n.width * scale);
    height = Math.round(n.height * scale);
  }
  return {
    ...n,
    width,
    height,
    x: n.x + (west ? n.width - width : 0),
    y: n.y + (north ? n.height - height : 0),
  };
}
export function sections(body: string) {
  const lines = body.split(/\r?\n/),
    parts: { path: string; start: number; end: number; label: string }[] = [],
    stack: { level: number; index: number }[] = [];
  let fence = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i],
      marker = line.trim().match(/^(`{3,}|~{3,})/)?.[1];
    if (marker && !fence) {
      fence = marker;
      continue;
    }
    if (fence) {
      if (marker?.startsWith(fence)) fence = "";
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (h) {
      while (stack.length && stack.at(-1)!.level >= h[1].length)
        parts[stack.pop()!.index].end = i;
      stack.push({ level: h[1].length, index: parts.length });
      parts.push({
        path: "#" + h[2],
        start: i,
        end: lines.length,
        label: h[2],
      });
    }
    const block = line.match(/(?:^|\s)\^([A-Za-z0-9-]+)\s*$/);
    if (block) {
      let start = i;
      while (
        start > 0 &&
        lines[start - 1].trim() &&
        !/^#/.test(lines[start - 1])
      )
        start--;
      parts.push({
        path: "#^" + block[1],
        start,
        end: i + 1,
        label: "^" + block[1],
      });
    }
  }
  return parts.map((p) => ({
    ...p,
    body: lines.slice(p.start, p.end).join("\n"),
  }));
}
export function excerpt(body: string, subpath?: string) {
  if (!subpath) return body;
  const q = subpath.toLowerCase();
  return (
    sections(body).find((s) => s.path.toLowerCase() === q)?.body ??
    "Section unavailable: " + subpath
  );
}
