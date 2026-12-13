import {
  bounds,
  directions,
  excerpt,
  type Canvas,
  type Rect,
  type Side,
} from "./canvasModel";
import { getAttachment, title, type Vault } from "./vault";
import { attachmentType } from "./attachment.mjs";

const colors = [
  "#e7615b",
  "#ee9c44",
  "#d9be46",
  "#55b579",
  "#47b8c5",
  "#a98dec",
];
const color = (code?: string) =>
  code && /^#[\da-f]{6}$/i.test(code) ? code : colors[Number(code) - 1];
const cx = (n: Rect) => n.x + n.width / 2,
  cy = (n: Rect) => n.y + n.height / 2;
function towards(a: Rect, b: Rect): Side {
  const dx = cx(b) - cx(a),
    dy = cy(b) - cy(a);
  return Math.abs(dx) > Math.abs(dy)
    ? dx > 0
      ? "right"
      : "left"
    : dy > 0
      ? "bottom"
      : "top";
}
function pin(n: Rect, s: Side) {
  const d = directions[s] || directions.right;
  return { x: cx(n) + (d.x * n.width) / 2, y: cy(n) + (d.y * n.height) / 2, d };
}
// An image export is a projection of the JSON model. Do not rasterize foreign
// documents, open remote URLs or mutate the active canvas and its selection.
export async function exportImage(
  doc: Canvas,
  v: Vault,
  crop: Rect | undefined,
  privacy: boolean,
) {
  if (!doc.nodes.length) return;
  const all = bounds(doc.nodes);
  const region = crop || {
    x: all.x - 40,
    y: all.y - 72,
    width: all.width + 80,
    height: all.height + 112,
  };
  const factor = Math.min(
    2,
    8192 / Math.max(region.width, region.height),
    Math.sqrt(24e6 / (region.width * region.height)),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(region.width * factor);
  canvas.height = Math.ceil(region.height * factor);
  const ctx = canvas.getContext("2d")!;
  const style = getComputedStyle(document.body);
  const token = (k: string, d: string) => style.getPropertyValue(k).trim() || d;
  const bg = token("--bg", "#1e1e1e"),
    fg = token("--text", "#ddd"),
    line = token("--line", "#505050");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(factor, factor);
  ctx.translate(-region.x, -region.y);
  ctx.font = '16px "Inter Variable",sans-serif';
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  for (const e of doc.edges) {
    const a = nodes.get(e.fromNode),
      b = nodes.get(e.toNode);
    if (!a || !b) continue;
    const p = pin(a, e.fromSide || towards(a, b)),
      q = pin(b, e.toSide || towards(b, a)),
      d = Math.max(45, Math.hypot(p.x - q.x, p.y - q.y) * 0.44);
    ctx.strokeStyle = color(e.color) || token("--dim", "#888");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.bezierCurveTo(
      p.x + p.d.x * d,
      p.y + p.d.y * d,
      q.x + q.d.x * d,
      q.y + q.d.y * d,
      q.x,
      q.y,
    );
    ctx.stroke();
    for (const t of [
      e.fromEnd === "arrow" ? p : null,
      e.toEnd !== "none" ? q : null,
    ]) {
      if (!t) continue;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y);
      ctx.lineTo(t.x + t.d.x * 12 + t.d.y * 6, t.y + t.d.y * 12 - t.d.x * 6);
      ctx.lineTo(t.x + t.d.x * 12 - t.d.y * 6, t.y + t.d.y * 12 + t.d.x * 6);
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fill();
    }
    if (e.label && !privacy) {
      const x = (p.x + q.x) / 2 + (p.d.x + q.d.x) * d * 0.375,
        y = (p.y + q.y) / 2 + (p.d.y + q.d.y) * d * 0.375;
      ctx.textAlign = "center";
      ctx.strokeStyle = bg;
      ctx.lineWidth = 6;
      ctx.strokeText(e.label, x, y);
      ctx.fillStyle = fg;
      ctx.fillText(e.label, x, y);
      ctx.textAlign = "left";
    }
  }
  for (const n of doc.nodes) {
    if (
      n.x > region.x + region.width ||
      n.x + n.width < region.x ||
      n.y > region.y + region.height + 40 ||
      n.y + n.height < region.y
    )
      continue;
    const hue = color(n.color) || line;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(n.x, n.y, n.width, n.height, 9);
    if (n.type !== "group") {
      ctx.fillStyle = bg;
      ctx.fill();
    }
    ctx.fillStyle = hue;
    ctx.globalAlpha = 0.115;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.strokeStyle = hue;
    ctx.stroke();
    ctx.fillStyle = fg;
    if (n.type === "group" && !privacy)
      ctx.fillText(n.label || "Group", n.x, n.y - 12);
    ctx.clip();
    const file = n.type === "group" ? n.background : n.file;
    let hasImage = false;
    if (file && !privacy && attachmentType(file)?.startsWith("image/")) {
      let src: string | undefined;
      try {
        src = await getAttachment(file);
        if (src) {
          const img = new Image();
          img.src = src;
          await img.decode();
          if (n.backgroundStyle === "repeat") {
            ctx.fillStyle = ctx.createPattern(img, "repeat") || bg;
            ctx.fillRect(n.x, n.y, n.width, n.height);
          } else {
            const scale = (
              n.type === "group" && n.backgroundStyle !== "ratio"
                ? Math.max
                : Math.min
            )(n.width / img.width, n.height / img.height);
            ctx.drawImage(
              img,
              cx(n) - (img.width * scale) / 2,
              cy(n) - (img.height * scale) / 2,
              img.width * scale,
              img.height * scale,
            );
          }
          hasImage = true;
        }
      } catch {
      } finally {
        if (src?.startsWith("blob:")) URL.revokeObjectURL(src);
      }
    }
    if (n.type !== "group" && !hasImage) {
      if (privacy) {
        ctx.fillStyle = line;
        for (let y = 0; y < 4 && y * 24 + 35 < n.height; y++) {
          ctx.beginPath();
          ctx.roundRect(
            n.x + 14,
            n.y + 16 + y * 24,
            (n.width - 28) * (y === 3 ? 0.61 : 0.89),
            8,
            4,
          );
          ctx.fill();
        }
      } else {
        const body =
          n.type === "file" && file
            ? title(file) + "\n\n" + excerpt(v[file] || "", n.subpath)
            : n.text || n.url || "";
        let y = n.y + 30;
        for (const para of body
          .slice(0, 8000)
          .replace(/\[\[|\]\]|\*\*/g, "")
          .split("\n")) {
          let row = "";
          for (const word of para.split(" ")) {
            if (row && ctx.measureText(row + " " + word).width > n.width - 28) {
              ctx.fillText(row, n.x + 14, y);
              y += 23;
              row = "";
            }
            row += (row ? " " : "") + word;
          }
          ctx.fillText(row, n.x + 14, y);
          y += 23;
          if (y > n.y + n.height) break;
        }
      }
    }
    ctx.restore();
  }
  const image = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/png"),
  );
  if (!image) throw Error("Image encoding failed");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(image);
  a.download = "Canvas.png";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
