import { Button } from "./ui/button";
import { preferences as scopedStorage } from "./account";
import {
  useId,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  type PointerEvent as PE,
} from "react";
import {
  Plus,
  Minus,
  Undo2,
  Redo2,
  Link2,
  Maximize,
  Trash2,
  Group,
  Copy,
  FlipHorizontal2,
  Lock,
  Unlock,
  ExternalLink,
  FileText,
  ArrowRight,
  CornerDownLeft,
  MoreHorizontal,
  AlignStartVertical,
  SquarePen,
  Scan,
  Palette,
  MousePointer2,
  X,
  Settings2,
  ChevronDown,
  Images,
  Layers,
} from "lucide-react";
import { title, getAttachment } from "./vault";
import { preview } from "./Editor";
import type { Args } from "./Views";
import {
  bounds,
  contains,
  directions as dirs,
  withContents,
  subset,
  replicate,
  unique,
  layout,
  layouts,
  snap,
  resize,
  sections,
  excerpt,
  type Guides,
  type Snap,
  type Point,
  type Rect,
  type Node,
  type Edge,
  type Side,
  type Canvas,
} from "./canvasModel";
import { parseConfig, project, rowsFor, show } from "./BaseModel";
import { exportImage } from "./canvasExport";
import "./canvas.css";
type BoardArgs = Omit<Args, "createNote"> & {
  createNote?: (key: string, text: string) => Promise<boolean>;
};
function CanvasPicker({
  files,
  media,
  onSelect,
}: {
  files: string[];
  media?: boolean;
  onSelect: (file: string) => void;
}) {
  const action = media ? "Add media" : "Add note";
  return (
    <div className="cvPicker" title={action}>
      {media ? <Images aria-hidden="true" /> : <FileText aria-hidden="true" />}
      <span>{media ? "Media" : "Note"}</span>
      <ChevronDown aria-hidden="true" />
      <select
        value=""
        aria-label={action}
        onChange={(e) => onSelect(e.target.value)}
      >
        <option value="" disabled>
          {action}
        </option>
        {files.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
    </div>
  );
}
function CanvasZoom({
  scale,
  zoom,
  fit,
}: {
  scale: number;
  zoom: (by: number) => void;
  fit: () => void;
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        title="Zoom in"
        aria-label="Zoom in"
        onClick={() => zoom(1.25)}
      >
        <Plus />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="cvZoom"
        title="Reset zoom"
        aria-label="Reset zoom"
        onClick={() => zoom(1 / scale)}
      >
        {Math.round(scale * 100)}%
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Zoom out"
        aria-label="Zoom out"
        onClick={() => zoom(0.8)}
      >
        <Minus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        title="Zoom to fit"
        aria-label="Zoom to fit"
        onClick={fit}
      >
        <Maximize />
      </Button>
    </>
  );
}
const colors = [
  "#e7615b",
  "#ee9c44",
  "#d9be46",
  "#55b579",
  "#47b8c5",
  "#a98dec",
];
const palette = (c?: string) =>
  c && /^#[a-f\d]{6}$/i.test(c) ? c : colors[Number(c) - 1] || "var(--dim)";
const macCanvas = /Mac|iPhone|iPad/.test(navigator.platform);
function read(s: string): Canvas | null {
  try {
    const d = JSON.parse(s);
    if (!d || Array.isArray(d) || typeof d !== "object") return null;
    if (d.nodes === undefined) d.nodes = [];
    if (d.edges === undefined) d.edges = [];
    if (!Array.isArray(d.nodes) || !Array.isArray(d.edges)) return null;
    if (
      d.nodes.some(
        (n: Node) =>
          ![n.x, n.y, n.width, n.height].every(Number.isFinite) ||
          n.width <= 0 ||
          n.height <= 0 ||
          ![
            n.file,
            n.text,
            n.label,
            n.url,
            n.color,
            n.type,
            n.background,
            n.backgroundStyle,
            n.subpath,
          ].every((x) => x == null || typeof x === "string"),
      )
    )
      return null;
    if (
      d.edges.some(
        (e: Edge) =>
          [e.color, e.fromSide, e.toSide, e.fromEnd, e.toEnd].some(
            (x) => x != null && typeof x !== "string",
          ) ||
          typeof e.fromNode !== "string" ||
          typeof e.toNode !== "string" ||
          (e.label != null && typeof e.label !== "string"),
      )
    )
      return null;
    const ids = [...d.nodes, ...d.edges].map((n) => n.id);
    if (
      ids.some((id) => typeof id !== "string" || !id) ||
      new Set(ids).size !== ids.length
    )
      return null;
    return d;
  } catch {
    return null;
  }
}
const mid = (n: Rect) => ({ x: n.x + n.width / 2, y: n.y + n.height / 2 });
function toward(a: Rect, b: Rect): Side {
  const x = mid(b).x - mid(a).x,
    y = mid(b).y - mid(a).y;
  return Math.abs(x) > Math.abs(y)
    ? x > 0
      ? "right"
      : "left"
    : y > 0
      ? "bottom"
      : "top";
}
function point(n: Rect, side: Side, d = 0) {
  const dir = Object.hasOwn(dirs, side) ? dirs[side] : dirs.right;
  return {
    x: mid(n).x + dir.x * (n.width / 2 + d),
    y: mid(n).y + dir.y * (n.height / 2 + d),
  };
}
function curve(
  a: Node,
  b: Rect,
  from: Side = toward(a, b),
  to: Side = toward(b, a),
) {
  const p = point(a, from),
    q = point(b, to),
    d = Math.max(45, Math.hypot(p.x - q.x, p.y - q.y) * 0.44),
    c = point(a, from, d),
    r = point(b, to, d);
  return {
    d:
      "M" +
      p.x +
      " " +
      p.y +
      " C" +
      c.x +
      " " +
      c.y +
      " " +
      r.x +
      " " +
      r.y +
      " " +
      q.x +
      " " +
      q.y,
    x: (p.x + 3 * c.x + 3 * r.x + q.x) / 8,
    y: (p.y + 3 * c.y + 3 * r.y + q.y) / 8,
  };
}
function CardMarkdown({
  text,
  path = "",
  v,
}: {
  text: string;
  path?: string;
  v: Args["v"];
}) {
  const rendered = useMemo(
    () => preview(text.slice(0, 6000), v, path),
    [text, path, v],
  );
  return (
    <div
      className="cvMarkdown"
      inert
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
}
function baseViews(file: string, v: Args["v"]): string[] {
  try {
    return parseConfig(v[file]).views.map(
      (view: { name?: string }, i: number) => view.name || "View " + (i + 1),
    );
  } catch {
    return [];
  }
}
function BaseCard({
  node,
  v,
  files,
  open,
}: {
  node: Node;
  v: Args["v"];
  files: string[];
  open: Args["open"];
}) {
  return useMemo(() => {
    try {
      const path = node.file!,
        cfg = parseConfig(v[path]),
        view =
          cfg.views.find(
            (t: { name?: string }) => node.subpath === "#" + t.name,
          ) || cfg.views[0];
      const columns = (view.order?.length ? view.order : ["file.name"]).slice(
        0,
        6,
      ) as string[];
      const rows = project(rowsFor(v, files), cfg, view, "", v, path, columns);
      return (
        <div className="cvBase">
          <small>
            {view.name || view.type} · {rows.length} files
          </small>
          <table>
            <thead>
              <tr>
                {columns.map((k) => (
                  <th key={k}>
                    {String(
                      cfg.properties?.[k]?.displayName ?? k.split(".").pop(),
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 60).map((row) => (
                <tr key={row.path}>
                  {columns.map((k, i) => (
                    <td key={k}>
                      {i === 0 ? (
                        <button onClick={() => open(row.path)}>
                          {show(row.get(k)) || title(row.path)}
                        </button>
                      ) : (
                        show(row.get(k))
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } catch {
      return <p>Open this base to inspect its configuration.</p>;
    }
  }, [node.file, node.subpath, v, files, open]);
}

function LocalMedia({
  file,
  background,
}: {
  file: string;
  background?: string;
}) {
  const [url, U] = useState("");
  useEffect(() => {
    let disposed = false,
      src = "";
    getAttachment(file)
      .then((value) => {
        if (!value) return;
        src = value;
        if (!disposed) U(value);
        else if (value.startsWith("blob:")) URL.revokeObjectURL(value);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (src.startsWith("blob:")) URL.revokeObjectURL(src);
    };
  }, [file]);
  if (background)
    return url ? (
      <div
        className="cvBackground"
        style={{
          backgroundImage: 'url("' + url + '")',
          backgroundSize:
            background === "ratio"
              ? "contain"
              : background === "repeat"
                ? "auto"
                : "cover",
          backgroundRepeat: background === "repeat" ? "repeat" : "no-repeat",
        }}
      />
    ) : null;
  if (url && /\.(mp3|wav|m4a|flac|ogg)$/i.test(file))
    return (
      <>
        <p>{title(file)}</p>
        <audio src={url} controls />
      </>
    );
  if (url && /\.(webm|mov|mp4|ogv)$/i.test(file))
    return <video src={url} controls playsInline preload="metadata" />;
  return url ? (
    <img src={url} alt={title(file)} draggable={false} />
  ) : (
    <div>{file}</div>
  );
}
type Gesture = {
  move?: (e: PE, p: Point) => void;
  end?: (e: PE, p: Point) => void;
};
export function Board(props: BoardArgs) {
  const doc = useMemo(() => read(props.s), [props.s]);
  return doc ? (
    <Workspace {...props} doc={doc} />
  ) : (
    <div className="baseWarning">
      Invalid canvas. Check node positions, unique identifiers and edge data in
      the original JSON file.
    </div>
  );
}
function Workspace({
  s,
  v,
  save,
  open,
  doc,
  attachments = [],
  edit,
  createNote,
}: BoardArgs & { doc: Canvas }) {
  const markerId = "edge-" + useId().replaceAll(":", "");
  const root = useRef<HTMLDivElement>(null),
    gesture = useRef<Gesture | null>(null),
    undo = useRef<string[]>([]),
    redo = useRef<string[]>([]),
    last = useRef({ key: "", at: 0 }),
    space = useRef(false);
  const [p, P] = useState({ x: 0, y: 0, z: 1 }),
    [selected, Sel] = useState<string[]>([]),
    [draft, Draft] = useState<Canvas | null>(null),
    [edge, E] = useState(""),
    [editing, Edit] = useState(""),
    [box, Box] = useState<Rect | null>(null),
    [wire, Wire] = useState<{ from: string; side: Side; to: Point } | null>(
      null,
    ),
    [locked, SetLocked] = useState(false),
    [url, U] = useState<string | null>(null);
  const board = draft || doc,
    nodes = new Map(board.nodes.map((n) => [n.id, n])),
    chosen = board.nodes.filter((n) => selected.includes(n.id)),
    line = board.edges.find((e) => e.id === edge);
  const size = () => root.current!.getBoundingClientRect();
  const toWorld = (x: number, y: number) => ({
    x: (x - p.x) / p.z,
    y: (y - p.y) / p.z,
  });
  const world = (e: { clientX: number; clientY: number }) =>
    toWorld(e.clientX - size().left, e.clientY - size().top);
  const [menu, Menu] = useState<{
      x: number;
      y: number;
      mode: string;
      drawn?: Rect;
    } | null>(null),
    [prefs, Prefs] = useState<Snap>(() => {
      try {
        const d = JSON.parse(
          scopedStorage.getItem("slate:canvas-snap") || "{}",
        );
        return { grid: !!d.grid, objects: d.objects !== false };
      } catch {
        return { grid: false, objects: true };
      }
    }),
    [guides, Guide] = useState<Guides>({}),
    [selectMode, Multi] = useState(false),
    [name, Name] = useState(""),
    [message, Message] = useState(""),
    [connecting, Connect] = useState<{ from: string; side: Side } | null>(null),
    [privacy, Privacy] = useState(false),
    [exporting, Exporting] = useState(false),
    [creating, Creating] = useState(false);
  const touches = useRef(new Map<number, Point>()),
    lastTap = useRef({ at: 0, key: "", x: 0, y: 0 }),
    hold = useRef(0),
    pointer = useRef<number | null>(null),
    pinching = useRef(false),
    lastPoint = useRef<Point | null>(null),
    expected = useRef(s),
    clip = useRef<Canvas | null>(null);
  const active = chosen.length === 1 ? chosen[0] : undefined;
  const images = attachments.filter((k) =>
    /\.(png|jpe?g|webp|avif|gif)$/i.test(k),
  );
  const margin = () => Math.max(0, (size().width - 290) / 2);
  function show(mode: string, x?: number, y?: number, drawn?: Rect) {
    Name("");
    Message("");
    if (!mode) {
      Menu(null);
      Connect(null);
      return;
    }
    Menu({
      x: Math.max(6, Math.min(x ?? menu?.x ?? margin(), size().width - 282)),
      y: Math.max(6, Math.min(y ?? menu?.y ?? 58, size().height - 420)),
      mode,
      drawn:
        drawn ??
        (mode === "files" || mode === "media" || mode === "draw-url"
          ? menu?.drawn
          : undefined),
    });
  }
  useEffect(() => {
    try {
      scopedStorage.setItem("slate:canvas-snap", JSON.stringify(prefs));
    } catch {}
  }, [prefs]);
  useEffect(() => () => clearTimeout(hold.current), []);
  useLayoutEffect(() => {
    if (expected.current !== s) {
      undo.current = [];
      redo.current = [];
      last.current.key = "";
      expected.current = s;
    }
  }, [s]);
  function fitSelected() {
    if (chosen.length) fit(chosen);
  }
  function focusCard(n: Node) {
    clear();
    Sel([n.id]);
    if (n.type === "text") {
      const el = Array.from(
        root.current!.querySelectorAll<HTMLElement>("[data-card]"),
      ).find((c) => c.dataset.card === n.id);
      el?.querySelector("textarea")?.focus({ preventScroll: true });
    } else if (n.type === "link") {
      show("change-url");
      Name(n.url || "");
    } else if (
      n.type === "group" ||
      (n.type === "file" &&
        n.file &&
        Object.hasOwn(v, n.file) &&
        /\.md$/i.test(n.file))
    )
      Edit(n.id);
    else if (
      n.file &&
      (Object.hasOwn(v, n.file) || attachments.includes(n.file))
    )
      open(n.file);
  }
  function copyText(set: Canvas) {
    const contents = set.nodes
      .map(
        (n) =>
          n.text ||
          n.url ||
          (n.file ? "![[" + n.file + (n.subpath || "") + "]]" : n.label) ||
          "",
      )
      .join("\n\n");
    return contents || JSON.stringify(set);
  }
  function pasteSet(set: Canvas, at?: Point) {
    if (!set.nodes.length || locked) return;
    const source = (set as Canvas & { center?: Point }).center,
      center =
        source && Number.isFinite(source.x) && Number.isFinite(source.y)
          ? source
          : mid(bounds(set.nodes)),
      target = at || toWorld(size().width / 2, size().height / 2),
      d = { x: target.x - center.x, y: target.y - center.y };
    const { next, ids } = replicate(doc, set, d);
    commit(next);
    clear();
    Sel(ids);
  }
  function clipboard(e: React.ClipboardEvent) {
    if (
      (e.target as Element).closest(
        "textarea,input,select,[contenteditable]",
      ) ||
      (locked && e.type !== "copy")
    )
      return;
    if (e.type === "paste") {
      const data =
          e.clipboardData.getData("obsidian/canvas") ||
          e.clipboardData.getData("application/x-slate-canvas"),
        txt = e.clipboardData.getData("text/plain");
      const parsed = data && read(data);
      if (parsed) pasteSet(parsed);
      else if (clip.current && txt === copyText(clip.current))
        pasteSet(clip.current);
      else if (txt) add(/^https?:\/\/\S+$/i.test(txt) ? "link" : "text", txt);
      else return;
    } else {
      if (!selected.length) return;
      const set = subset(doc, selected);
      clip.current = set;
      const data = JSON.stringify({ ...set, center: mid(bounds(set.nodes)) });
      e.clipboardData.setData("obsidian/canvas", data);
      e.clipboardData.setData("application/x-slate-canvas", data);
      e.clipboardData.setData("text/plain", copyText(set));
      if (e.type === "cut") {
        remove(withContents(doc, selected));
      }
    }
    e.preventDefault();
    e.stopPropagation();
  }
  function arrange(mode: (typeof layouts)[number]) {
    commit(layout(doc, chosen, mode));
  }
  function reorder(front: boolean) {
    const ids = new Set(withContents(doc, selected));
    const grouped = doc.nodes.filter((n) => ids.has(n.id)),
      others = doc.nodes.filter((n) => !ids.has(n.id));
    commit({
      ...doc,
      nodes: front ? [...others, ...grouped] : [...grouped, ...others],
    });
  }
  function setBackground(n: Node) {
    return (
      <>
        <label>
          Background image
          <select
            aria-label="Background image"
            value={n.background || ""}
            onChange={(e) =>
              updateNode(n, { background: e.target.value || undefined })
            }
          >
            <option value="">None</option>
            {images.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        {n.background && (
          <label>
            Background style
            <select
              value={n.backgroundStyle || "cover"}
              onChange={(e) =>
                updateNode(n, {
                  backgroundStyle: e.target.value as Node["backgroundStyle"],
                })
              }
            >
              <option value="cover">Cover</option>
              <option value="ratio">Keep ratio</option>
              <option value="repeat">Repeat</option>
            </select>
          </label>
        )}
      </>
    );
  }
  async function convert(n: Node) {
    if (!createNote || creating || !name.trim()) return;
    const key = name.trim().replace(/\.md$/i, "") + ".md";
    if (
      key
        .split("/")
        .some((s) => !s || s.startsWith(".") || /[\\:*?"<>|]/.test(s)) ||
      Object.keys(v).some((k) => k.toLowerCase() === key.toLowerCase())
    )
      return Message("Choose a valid, unused note path.");
    Creating(true);
    try {
      if (!(await createNote(key, n.text || "")))
        return Message("The note could not be saved. Your card was kept.");
      const { text, ...rest } = n;
      commit({
        ...doc,
        nodes: doc.nodes.map((item) =>
          item.id === n.id ? { ...rest, type: "file", file: key } : item,
        ),
      });
      show("");
    } catch {
      Message("Could not convert this card.");
    } finally {
      Creating(false);
    }
  }
  function addGroup() {
    const pos =
      lastPoint.current || toWorld(size().width / 2, size().height / 2);
    const n: Node = {
      id: unique(),
      type: "group",
      label: "Group",
      x: Math.round(pos.x - 210),
      y: Math.round(pos.y - 150),
      width: 420,
      height: 300,
      ...menu?.drawn,
    };
    commit({ ...doc, nodes: [n, ...doc.nodes] });
    clear();
    Sel([n.id]);
    Edit(n.id);
  }
  function selectionMenu(el: Element, x: number, y: number) {
    const k = el.closest<HTMLElement>("[data-card]")?.dataset.card,
      edge = el.closest<SVGElement>("[data-edge]")?.dataset.edge;
    const r = size();
    lastPoint.current = toWorld(x - r.left, y - r.top);
    if (k && !selected.includes(k)) Sel([k]);
    if (!k) Sel([]);
    E(edge || "");
    Edit("");
    Connect(null);
    show(
      !locked && k ? "cards" : !locked && edge ? "edge" : "canvas",
      x - r.left,
      y - r.top,
    );
  }
  function abortGesture() {
    clearTimeout(hold.current);
    gesture.current = null;
    pointer.current = null;
    Draft(null);
    Wire(null);
    Box(null);
    Guide({});
  }
  function onDown(e: PE) {
    const target = e.target as Element;
    if (target.closest(".cvTool")) return;
    if (menu) {
      show("");
      e.preventDefault();
      return;
    }
    if (e.pointerType !== "touch") {
      start(e);
      return;
    }
    if (target.closest("a,input,button,video,audio,select,textarea:focus"))
      return;
    const pts = touches.current;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root.current!.setPointerCapture(e.pointerId);
    if (pts.size > 1) {
      abortGesture();
      pinching.current = true;
      e.preventDefault();
      return;
    }
    if (target.closest("[data-resize],[data-handle],[data-end]")) {
      start(e);
      return;
    }
    const card = target.closest<HTMLElement>("[data-card]")?.dataset.card;
    const tapped = card ? nodes.get(card) : undefined;
    const line = target.closest<SVGElement>("[data-edge]")?.dataset.edge;
    let moved = false,
      held = false;
    const moveCard =
      !!card && selected.includes(card) && !locked && !selectMode;
    const origin = { x: e.clientX, y: e.clientY };
    clearTimeout(hold.current);
    hold.current = window.setTimeout(() => {
      if (moved) return;
      held = true;
      selectionMenu(target, origin.x, origin.y);
    }, 550);
    if (moveCard || (selectMode && tapped)) {
      start(e);
      return;
    }
    begin(e, {
      move: (m) => {
        const dx = m.clientX - origin.x,
          dy = m.clientY - origin.y;
        if (held || (!moved && Math.hypot(dx, dy) < 5)) return;
        moved = true;
        clearTimeout(hold.current);
        P({ ...p, x: p.x + dx, y: p.y + dy });
      },
      end: () => {
        if (held || moved || locked) return;
        const key = card || line || "",
          t = lastTap.current;
        const twice =
          t.key === key &&
          Date.now() - t.at < 380 &&
          Math.hypot(t.x - origin.x, t.y - origin.y) < 24;
        lastTap.current = { ...origin, key, at: twice ? 0 : Date.now() };
        clear();
        if (tapped) {
          if (twice) focusCard(tapped);
          else Sel([tapped.id]);
        } else if (line) {
          E(line);
          if (twice) Edit(line);
        } else if (twice) add("text", "", world(e));
      },
    });
  }
  function onMove(e: PE) {
    const points = touches.current;
    const old = points.get(e.pointerId),
      next = { x: e.clientX, y: e.clientY };
    if (old) {
      if (Math.hypot(old.x - next.x, old.y - next.y) > 3)
        clearTimeout(hold.current);
      if (points.size === 2) {
        const b = [...points].find(([k]) => k !== e.pointerId)![1];
        const ratio =
          Math.hypot(next.x - b.x, next.y - b.y) /
          Math.max(1, Math.hypot(old.x - b.x, old.y - b.y));
        const rect = size(),
          a = {
            x: (old.x + b.x) / 2 - rect.left,
            y: (old.y + b.y) / 2 - rect.top,
          };
        P((view) => {
          const z = Math.max(0.015, Math.min(4, view.z * ratio));
          return {
            x: a.x + (next.x - old.x) / 2 - ((a.x - view.x) * z) / view.z,
            y: a.y + (next.y - old.y) / 2 - ((a.y - view.y) * z) / view.z,
            z,
          };
        });
      }
      points.set(e.pointerId, next);
    }
    if (!pinching.current && pointer.current === e.pointerId)
      gesture.current?.move?.(e, world(e));
  }
  function onEnd(e: PE) {
    if (
      e.type === "lostpointercapture" &&
      pointer.current !== e.pointerId &&
      !touches.current.has(e.pointerId)
    )
      return;
    touches.current.delete(e.pointerId);
    clearTimeout(hold.current);
    if (
      !pinching.current &&
      pointer.current === e.pointerId &&
      e.type === "pointerup"
    )
      gesture.current?.end?.(e, world(e));
    if (!touches.current.size) pinching.current = false;
    if (pointer.current === e.pointerId) abortGesture();
  }

  function fit(items: Node[] = doc.nodes) {
    const { width: w, height: h } = size();
    if (!items.length) return P({ x: w / 2, y: h / 2, z: 1 });
    const b = bounds(items),
      z = Math.max(
        0.015,
        Math.min(
          1.45,
          Math.max(80, w - 100) / b.width,
          Math.max(80, h - 170) / b.height,
        ),
      );
    P({ x: w / 2 - mid(b).x * z, y: h / 2 - mid(b).y * z, z });
  }
  useLayoutEffect(() => {
    fit();
  }, []);
  useEffect(() => {
    const el = root.current!;
    function wheel(e: WheelEvent) {
      if (
        (e.target as HTMLElement).closest(
          "textarea,select,input,.cvTool,.picked .cvCopy,.picked .cvMarkdown",
        ) &&
        !e.ctrlKey
      )
        return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || space.current) {
        zoom(
          Math.exp(-e.deltaY * 0.003),
          e.clientX - size().left,
          e.clientY - size().top,
        );
      } else
        P((a) => ({
          ...a,
          x: a.x - (e.shiftKey ? e.deltaY || e.deltaX : e.deltaX),
          y: a.y - (e.shiftKey ? 0 : e.deltaY),
        }));
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  function zoom(by: number, x = size().width / 2, y = size().height / 2) {
    P((a) => {
      const z = Math.min(4, Math.max(0.015, a.z * by));
      return { x: x - ((x - a.x) * z) / a.z, y: y - ((y - a.y) * z) / a.z, z };
    });
  }
  function commit(next: Canvas, key = "") {
    if (locked) return;
    const txt = JSON.stringify(next, null, 2);
    if (s === txt) return;
    if (
      !key ||
      last.current.key !== key ||
      Date.now() - last.current.at > 800
    ) {
      undo.current.push(s);
      if (undo.current.length > 60) undo.current.shift();
    }
    last.current = { key, at: Date.now() };
    redo.current = [];
    expected.current = txt;
    save(txt);
  }
  function history(forward = false) {
    if (locked) return;
    const a = forward ? redo : undo,
      b = forward ? undo : redo,
      txt = a.current.pop();
    if (txt) {
      b.current.push(s);
      last.current.key = "";
      clear();
      expected.current = txt;
      save(txt);
    }
  }
  function clear() {
    Guide({});
    Connect(null);
    Menu(null);
    U(null);
    Sel([]);
    E("");
    Edit("");
    Wire(null);
  }
  function updateNode(n: Node, patch: Partial<Node>) {
    commit(
      {
        ...doc,
        nodes: doc.nodes.map((item) =>
          item.id === n.id ? { ...item, ...patch } : item,
        ),
      },
      n.id,
    );
  }
  function updateEdge(e: Edge, patch: Partial<Edge>) {
    commit(
      {
        ...doc,
        edges: doc.edges.map((item) =>
          item.id === e.id ? { ...item, ...patch } : item,
        ),
      },
      e.id,
    );
  }
  function add(
    type = "text",
    data = "",
    pos = toWorld(size().width / 2, size().height / 2),
    drawn?: Rect,
  ) {
    if (locked) return;
    const width = type === "file" ? 350 : 270,
      height = type === "file" ? 235 : 153;
    const n: Node = {
      id: unique(),
      type,
      x: Math.round(pos.x - width / 2),
      y: Math.round(pos.y - height / 2),
      width,
      height,
      ...drawn,
      ...(type === "file"
        ? { file: data }
        : type === "link"
          ? { url: data }
          : { text: data }),
    };
    while (!drawn && doc.nodes.some((o) => o.x === n.x && o.y === n.y)) {
      n.x += 42;
      n.y += 42;
    }
    const source = connecting && nodes.get(connecting.from);
    const added = source
      ? [
          ...doc.edges,
          {
            id: unique(),
            fromNode: source.id,
            toNode: n.id,
            fromSide: connecting!.side,
            toSide: toward(n, source),
          },
        ]
      : doc.edges;
    commit({ ...doc, nodes: [...doc.nodes, n], edges: added });
    clear();
    Sel([n.id]);
    if (type === "text")
      requestAnimationFrame(() =>
        root.current
          ?.querySelector<HTMLTextAreaElement>(
            '[data-card="' + n.id + '"] textarea',
          )
          ?.focus(),
      );
  }
  function remove(ids = selected) {
    if (locked || (!selected.length && !edge)) return;
    commit({
      ...doc,
      nodes: doc.nodes.filter((n) => !ids.includes(n.id)),
      edges: doc.edges.filter(
        (e) =>
          e.id !== edge && !ids.includes(e.fromNode) && !ids.includes(e.toNode),
      ),
    });
    clear();
  }
  function recolor(color?: string) {
    if (line) updateEdge(line, { color });
    else
      commit({
        ...doc,
        nodes: doc.nodes.map((n) =>
          selected.includes(n.id) ? { ...n, color } : n,
        ),
      });
  }
  function group() {
    if (!chosen.length) return;
    const b = bounds(chosen);
    const n = {
      type: "group",
      label: "Group",
      id: unique(),
      x: b.x - 20,
      y: b.y - 20,
      width: b.width + 40,
      height: b.height + 40,
    };
    commit({ ...doc, nodes: [n, ...doc.nodes] });
    Sel([n.id]);
    Edit(n.id);
  }
  function copies(ids: string[], offset = 24) {
    return replicate(doc, subset(doc, ids), { x: offset, y: offset });
  }
  function duplicate() {
    if (!selected.length) return;
    const { next, ids } = copies(selected);
    commit(next);
    Sel(ids);
  }
  function keys(e: React.KeyboardEvent) {
    if (menu && e.key === "Escape") {
      e.stopPropagation();
      show("");
      root.current?.focus();
      return;
    }
    if (
      (e.target as HTMLElement).closest("button") &&
      ["Enter", " "].includes(e.key)
    )
      return;
    if (
      e.target instanceof HTMLTextAreaElement &&
      !locked &&
      (e.ctrlKey || e.metaKey) &&
      ["b", "i", "k"].includes(e.key.toLowerCase())
    ) {
      const target = e.target,
        start = target.selectionStart,
        end = target.selectionEnd;
      const symbol =
        e.key.toLowerCase() === "b"
          ? "**"
          : e.key.toLowerCase() === "i"
            ? "*"
            : "[[";
      const right = symbol === "[[" ? "]]" : symbol;
      const value = target.value,
        next =
          value.slice(0, start) +
          symbol +
          value.slice(start, end) +
          right +
          value.slice(end);
      const id = target.closest<HTMLElement>("[data-card]")?.dataset.card;
      const n = id ? nodes.get(id) : undefined;
      if (n?.type === "text") updateNode(n, { text: next });
      else if (n?.file) edit(n.file, next);
      target.setSelectionRange(start, end);
      requestAnimationFrame(() =>
        target.setSelectionRange(start + symbol.length, end + symbol.length),
      );
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.target as HTMLElement).closest("textarea,input,select")) {
      if (e.key === "Escape") {
        Edit("");
        U(null);
        e.stopPropagation();
        root.current?.focus();
      }
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey,
      k = e.key.toLowerCase();
    if (e.code === "Space") space.current = true;
    else if (k === "+" || k === "=") zoom(1.25);
    else if (k === "-") zoom(0.8);
    else if (k === "0") fit();
    else if (k === "enter" && active && !locked) focusCard(active);
    else if (k === "escape" && gesture.current) abortGesture();
    else if (
      !ctrl &&
      k === "tab" &&
      e.target === root.current &&
      doc.nodes.length
    ) {
      const i = doc.nodes.findIndex((n) => n.id === selected[0]),
        n = doc.nodes[i + (e.shiftKey ? -1 : 1)];
      if (!n) return;
      clear();
      Sel([n.id]);
      if (
        n.x * p.z + p.x < 0 ||
        n.y * p.z + p.y < 0 ||
        (n.x + n.width) * p.z + p.x > size().width ||
        (n.y + n.height) * p.z + p.y > size().height
      )
        fit([n]);
    } else if (k === "f10" && e.shiftKey) {
      show(line ? "edge" : active || chosen.length ? "cards" : "canvas");
    } else if (
      ctrl &&
      k === "g" &&
      e.shiftKey &&
      !locked &&
      active?.type === "group"
    )
      remove();
    else if (
      (k === "arrowleft" ||
        k === "arrowright" ||
        k === "arrowup" ||
        k === "arrowdown") &&
      (!chosen.length || locked)
    ) {
      const d =
        dirs[k.slice(5).replace("up", "top").replace("down", "bottom") as Side];
      const step = e.shiftKey ? 125 : 36;
      P({ ...p, x: p.x - d.x * step, y: p.y - d.y * step });
    } else if (e.shiftKey && e.code === "Digit1") fit();
    else if (e.shiftKey && e.code === "Digit2" && chosen.length) fit(chosen);
    else if (ctrl && k === "z") history(e.shiftKey);
    else if (ctrl && k === "y") history(true);
    else if (ctrl && k === "a") {
      E("");
      Sel(doc.nodes.map((n) => n.id));
    } else if (ctrl && k === "d" && !locked) duplicate();
    else if (ctrl && k === "g" && !locked) group();
    else if (k === "escape") clear();
    else if (k === "backspace" || k === "delete") remove();
    else if (k === "enter" && line && !locked) Edit(line.id);
    else if (k.startsWith("arrow") && chosen.length && !locked) {
      const d =
        dirs[k.slice(5).replace("up", "top").replace("down", "bottom") as Side];
      if (!d) return;
      const step = e.shiftKey ? 20 : 1,
        moving = new Set(withContents(doc, selected));
      commit(
        {
          ...doc,
          nodes: doc.nodes.map((n) =>
            moving.has(n.id)
              ? { ...n, x: n.x + d.x * step, y: n.y + d.y * step }
              : n,
          ),
        },
        "move",
      );
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function begin(e: PE, g: Gesture) {
    e.preventDefault();
    e.stopPropagation();
    root.current!.focus({ preventScroll: true });
    root.current!.setPointerCapture(e.pointerId);
    pointer.current = e.pointerId;
    gesture.current = g;
  }
  function start(e: PE) {
    if (e.button === 2 || gesture.current) return;
    const el = e.target as HTMLElement;
    if (el.closest(".cvTool,button,select,input,a,audio,video")) return;
    const a = world(e),
      id = el.closest<HTMLElement>("[data-card]")?.dataset.card,
      n = id ? nodes.get(id) : undefined;
    if (e.button === 1 || space.current || locked) {
      begin(e, {
        move: (m) =>
          P({
            ...p,
            x: p.x + m.clientX - e.clientX,
            y: p.y + m.clientY - e.clientY,
          }),
      });
      return;
    }
    if (locked) return;
    if (
      n &&
      el.closest("textarea") &&
      !e.shiftKey &&
      !e.altKey &&
      !selectMode
    ) {
      E("");
      Sel([n.id]);
      return;
    }
    const endpoint = el.closest<SVGElement>("[data-end]")?.dataset.end;
    if (endpoint && line) {
      const source = endpoint === "from",
        fixed = nodes.get(source ? line.toNode : line.fromNode);
      if (!fixed) return;
      let moved = false;
      begin(e, {
        move: (m, to) => {
          if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4)
            return;
          moved = true;
          Wire({
            from: fixed.id,
            side:
              (source ? line.toSide : line.fromSide) ||
              toward(fixed, { ...to, width: 0, height: 0 }),
            to,
          });
        },
        end: (event, to) => {
          if (!moved) return;
          const hit = document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>("[data-card]")?.dataset.card;
          const dest = hit ? nodes.get(hit) : undefined;
          if (!dest) {
            remove();
            return;
          }
          if (dest === fixed) return;
          const side = toward(dest, { ...to, width: 0, height: 0 });
          updateEdge(
            line,
            source
              ? { fromNode: dest.id, fromSide: side }
              : { toNode: dest.id, toSide: side },
          );
        },
      });
      return;
    }
    const handle = el.closest<HTMLElement>("[data-handle]")?.dataset
      .handle as Side;
    if (n && handle) {
      begin(e, {
        move: (_, to) => Wire({ from: n.id, side: handle, to }),
        end: (event, to) => {
          const hit = document
            .elementFromPoint(event.clientX, event.clientY)
            ?.closest<HTMLElement>("[data-card]")?.dataset.card;
          const dest = hit && nodes.get(hit);
          if (dest && dest !== n) {
            const id = unique();
            commit({
              ...doc,
              edges: [
                ...doc.edges,
                {
                  id,
                  fromNode: n.id,
                  toNode: dest.id,
                  fromSide: handle,
                  toSide: toward(dest, { ...to, width: 0, height: 0 }),
                },
              ],
            });
            clear();
            E(id);
          } else if (
            !dest &&
            Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) > 8
          ) {
            lastPoint.current = to;
            Connect({ from: n.id, side: handle });
            show(
              "connection",
              event.clientX - size().left,
              event.clientY - size().top,
            );
          }
          Wire(null);
        },
      });
      return;
    }
    if (n) {
      E("");
      Edit("");
      const ids =
        e.shiftKey || selectMode
          ? selected.includes(n.id)
            ? selected.filter((k) => k !== n.id)
            : [...selected, n.id]
          : selected.includes(n.id)
            ? selected
            : [n.id];
      Sel(ids);
      if (!ids.includes(n.id)) return;
      const resizing = el.closest<HTMLElement>("[data-resize]")?.dataset.resize;
      const movingIds = resizing ? ids : withContents(doc, ids),
        moving = new Set(movingIds),
        movingGroup =
          !resizing &&
          doc.nodes.some(
            (item) => moving.has(item.id) && item.type === "group",
          ),
        anchors = doc.nodes.filter(
          (item) =>
            !moving.has(item.id) && (item.type === "group") === movingGroup,
        ),
        sourceBox = resizing
          ? n
          : bounds(doc.nodes.filter((item) => moving.has(item.id)));
      let latest: Canvas | null = null,
        clone: ReturnType<typeof copies> | undefined,
        cloning = false,
        cloneIds: Set<string> | undefined;
      let moved = false;
      begin(e, {
        move: (m, b) => {
          if (
            Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 3 &&
            !moved
          )
            return;
          moved = true;
          clearTimeout(hold.current);
          let dx = Math.round(b.x - a.x),
            dy = Math.round(b.y - a.y);
          // Modifiers may change during the gesture, before the single undoable commit.
          const duplicate = !resizing && (macCanvas ? m.altKey : m.ctrlKey);
          if (duplicate !== cloning) {
            cloning = duplicate;
            if (cloning && !clone) {
              clone = copies(movingIds, 0);
              cloneIds = new Set(clone.ids);
            }
          }
          const original = cloning ? clone!.next : doc,
            targets = cloning ? cloneIds! : moving;
          if (!space.current && !(macCanvas ? m.ctrlKey : m.altKey)) {
            const adjusted = snap(
              sourceBox,
              anchors,
              dx,
              dy,
              resizing,
              p.z,
              prefs,
            );
            dx = adjusted.dx;
            dy = adjusted.dy;
            Guide(adjusted.guides);
          } else Guide({});
          if (m.shiftKey && !resizing) {
            if (Math.abs(dx) > Math.abs(dy)) dy = 0;
            else dx = 0;
          }
          latest = {
            ...original,
            nodes: original.nodes.map((k) => {
              if (resizing && k === n) {
                return resize(k, resizing, dx, dy, m.shiftKey);
              }
              return !resizing && targets.has(k.id)
                ? { ...k, x: k.x + dx, y: k.y + dy }
                : k;
            }),
          };
          Draft(latest);
        },
        end: () => {
          if (latest) {
            commit(latest);
            if (cloning) Sel(clone!.ids);
          }
          Draft(null);
          if (!moved && e.pointerType === "touch" && !resizing && !selectMode) {
            if (
              lastTap.current.key === n.id &&
              Date.now() - lastTap.current.at < 380
            )
              focusCard(n);
            lastTap.current = {
              key: n.id,
              at: Date.now(),
              x: e.clientX,
              y: e.clientY,
            };
          }
          if (!moved && e.detail === 2 && n.type === "text" && !resizing)
            el.closest<HTMLElement>("[data-card]")
              ?.querySelector("textarea")
              ?.focus();
        },
      });
      return;
    }
    if (el.closest("[data-edge]")) return;
    E("");
    Edit("");
    if (!e.shiftKey) Sel([]);
    let drawn: Rect | undefined;
    begin(e, {
      move: (_, b) => {
        const r = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          width: Math.abs(a.x - b.x),
          height: Math.abs(a.y - b.y),
        };
        drawn = r;
        Box(r);
        const hits = doc.nodes
          .filter(
            (n) =>
              (n.type !== "group" || contains(r, n)) &&
              n.x + n.width >= r.x &&
              n.x <= r.x + r.width &&
              n.y + n.height >= r.y &&
              n.y <= r.y + r.height,
          )
          .map((n) => n.id);
        const next = new Set(e.shiftKey ? selected : []);
        for (const id of hits)
          if (next.has(id)) next.delete(id);
          else next.add(id);
        Sel([...next]);
      },
      end: (event) => {
        Box(null);
        if (
          !drawn ||
          (macCanvas ? !event.metaKey : !event.ctrlKey) ||
          Math.max(drawn.width, drawn.height) * p.z < 4
        )
          return;
        const area = {
          x: Math.round(drawn.x),
          y: Math.round(drawn.y),
          width: Math.max(96, Math.round(drawn.width)),
          height: Math.max(64, Math.round(drawn.height)),
        };
        lastPoint.current = mid(area);
        show(
          "draw",
          event.clientX - size().left,
          event.clientY - size().top,
          area,
        );
      },
    });
  }
  function actionsMenu() {
    if (!menu || (locked && menu.mode !== "canvas" && menu.mode !== "export"))
      return null;
    const mode = menu.mode;
    const action = (label: string, fn: () => void, keep = false) => (
      <button
        type="button"
        key={label}
        onClick={() => {
          if (!keep) show("");
          fn();
          if (
            !keep &&
            label !== "Edit" &&
            label !== "Edit label" &&
            label !== "Create group"
          )
            root.current?.focus({ preventScroll: true });
        }}
      >
        {label}
      </button>
    );
    const more = (label: string, page: string) =>
      action(label, () => show(page), true);
    const loc =
      lastPoint.current || toWorld(size().width / 2, size().height / 2);
    const isBase =
      active?.type === "file" && active.file && /\.base$/i.test(active.file);
    const isNote =
      active?.type === "file" && active.file && /\.md$/i.test(active.file);
    const files =
      mode === "swap" && isBase
        ? Object.keys(v).filter((k) => /\.base$/i.test(k))
        : mode === "media" || (mode === "swap" && !isNote)
          ? attachments
          : Object.keys(v).filter((k) => /\.md$/i.test(k));
    const matching = files.filter((k) =>
      k.toLowerCase().includes(name.toLowerCase()),
    );
    const addFiles = mode === "files" || mode === "media" || mode === "swap";
    const heading = (
      {
        canvas: "Canvas options",
        draw: "Create in selection",
        "draw-url": "Add web page",
        pinview: "Pin view",
        cards: "Card actions",
        edge: "Connection",
        align: "Align and arrange",
        connection: "Connect to",
        files: "Add note",
        media: "Add media",
        swap: "Swap file",
        section: "Show section",
        convert: "Convert to file",
        "change-url": "Change URL",
        export: "Export image",
      } as Record<string, string>
    )[mode];
    function followLine() {
      if (!line) return;
      const a = nodes.get(line.fromNode),
        b = nodes.get(line.toNode);
      if (!a || !b) return;
      const dest =
        Math.hypot(mid(a).x - loc.x, mid(a).y - loc.y) <=
        Math.hypot(mid(b).x - loc.x, mid(b).y - loc.y)
          ? b
          : a;
      fit([dest]);
      clear();
      Sel([dest.id]);
    }
    return (
      <div
        className="cvTool cvOptions"
        role="dialog"
        aria-label={heading}
        style={{
          left: menu.x,
          top: menu.y,
          maxHeight: "calc(100% - " + (menu.y + 8) + "px)",
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            show("");
            root.current?.focus();
          }
          e.stopPropagation();
        }}
      >
        <div className="row cvOptionHead">
          <strong>{heading}</strong>
          <i />
          <button aria-label="Close canvas menu" onClick={() => show("")}>
            <X />
          </button>
        </div>
        {mode === "draw" && (
          <>
            {action("Add card", () => add("text", "", loc, menu.drawn))}
            {more("Add note from vault", "files")}
            {attachments.length > 0 && more("Add media from vault", "media")}
            {more("Add web page", "draw-url")}
            {action("Create group", addGroup)}
          </>
        )}
        {mode === "draw-url" && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (/^https?:\/\//i.test(name))
                add("link", name, loc, menu.drawn);
              else Message("Enter an HTTP or HTTPS address.");
            }}
          >
            <input
              autoFocus
              required
              type="url"
              aria-label="Web address"
              value={name}
              onChange={(e) => Name(e.target.value)}
            />
            <button>Save</button>
          </form>
        )}
        {mode === "canvas" && (
          <>
            {!locked && (
              <>
                {action("Add card", () => add("text", "", loc))}
                {more("Add note from vault", "files")}
                {attachments.length > 0 &&
                  more("Add media from vault", "media")}
                {action("Add web page", () => U(""))}
                {action("Create group", addGroup)}
                {clip.current &&
                  action("Paste cards", () => pasteSet(clip.current!, loc))}
                <hr />
                <label>
                  Snap to grid
                  <input
                    type="checkbox"
                    checked={prefs.grid}
                    onChange={() => Prefs({ ...prefs, grid: !prefs.grid })}
                  />
                </label>
                <label>
                  Snap to objects
                  <input
                    type="checkbox"
                    checked={prefs.objects}
                    onChange={() =>
                      Prefs({ ...prefs, objects: !prefs.objects })
                    }
                  />
                </label>
              </>
            )}
            <label>
              Read only
              <input
                type="checkbox"
                checked={locked}
                onChange={() => {
                  clear();
                  SetLocked(!locked);
                }}
              />
            </label>
            {action("Zoom to fit", () => fit())}
            {doc.nodes.length > 0 && more("Export as PNG", "export")}
          </>
        )}
        {mode === "export" && (
          <>
            <label>
              Hide text
              <input
                type="checkbox"
                checked={privacy}
                onChange={() => Privacy(!privacy)}
              />
            </label>
            {[
              "Full canvas",
              "Visible area",
              ...(chosen.length ? ["Selection"] : []),
            ].map((label) =>
              action(
                label,
                async () => {
                  if (exporting) return;
                  Exporting(true);
                  Message("Rendering…");
                  try {
                    const scope =
                      label === "Selection" ? subset(doc, selected) : doc;
                    const crop =
                      label === "Visible area"
                        ? {
                            ...toWorld(0, 0),
                            width: size().width / p.z,
                            height: size().height / p.z,
                          }
                        : undefined;
                    await exportImage(scope, v, crop, privacy);
                    Message("PNG ready");
                  } catch {
                    Message("Could not export this canvas.");
                  } finally {
                    Exporting(false);
                  }
                },
                true,
              ),
            )}
          </>
        )}
        {mode === "connection" && (
          <>
            {action("Add card", () => add("text", "", loc))}
            {more("Add note from vault", "files")}
            {attachments.length > 0 && more("Add media from vault", "media")}
          </>
        )}
        {mode === "align" &&
          layouts.map((option) => action(option, () => arrange(option)))}
        {mode === "cards" && (
          <>
            {active && action("Edit", () => focusCard(active))}
            {active?.type === "text" &&
              createNote &&
              more("Convert to file…", "convert")}
            {active?.type === "file" && (
              <>
                {action("Open file", () => {
                  if (
                    active.file &&
                    (active.file in v || attachments.includes(active.file))
                  )
                    open(active.file);
                })}
                {more("Swap file", "swap")}
                {isBase && more("Pin view", "pinview")}
                {isNote && more("Narrow to heading or block", "section")}
              </>
            )}
            {active?.type === "link" &&
              active.url &&
              /^https?:\/\//i.test(active.url) && (
                <>
                  {action("Copy URL", () =>
                    navigator.clipboard.writeText(active.url!).catch(() => {}),
                  )}
                  {action("Open external link", () =>
                    window.open(active.url!, "_blank", "noopener,noreferrer"),
                  )}
                </>
              )}
            {active?.type === "group" && (
              <>
                {setBackground(active)}
                {more("Align and arrange", "align")}
                {action("Select group contents", () =>
                  Sel(
                    withContents(doc, [active.id]).filter(
                      (k) => k !== active.id,
                    ),
                  ),
                )}
                {action("Ungroup", () => remove())}
              </>
            )}
            {chosen.length > 1 && (
              <>
                {more("Align and arrange", "align")}
                {action("Create group", group)}
              </>
            )}
            {chosen.length === 2 &&
              action("Connect selected", () => {
                const [a, b] = selected.map((k) => nodes.get(k)!);
                commit({
                  ...doc,
                  edges: [
                    ...doc.edges,
                    {
                      id: unique(),
                      fromNode: a.id,
                      toNode: b.id,
                      fromSide: toward(a, b),
                      toSide: toward(b, a),
                    },
                  ],
                });
              })}
            {action("Bring to front", () => reorder(true))}
            {action("Send to back", () => reorder(false))}
            {action("Zoom to selection", fitSelected)}
            {action("Duplicate", duplicate)}
            {more("Export as PNG", "export")}
            {action("Remove", () => remove())}
          </>
        )}
        {mode === "edge" && line && (
          <>
            {action("Edit label", () => Edit(line.id))}
            {line.label &&
              action("Remove label", () =>
                updateEdge(line, { label: undefined }),
              )}
            {action("Follow connection", followLine)}
            <hr />
            {action("Nondirectional", () =>
              updateEdge(line, { fromEnd: "none", toEnd: "none" }),
            )}
            {action("Unidirectional", () =>
              updateEdge(line, { fromEnd: "none", toEnd: "arrow" }),
            )}
            {action("Bidirectional", () =>
              updateEdge(line, { fromEnd: "arrow", toEnd: "arrow" }),
            )}
            <hr />
            {action("Remove", () => remove())}
          </>
        )}
        {addFiles && (
          <>
            <input
              autoFocus
              aria-label="Find file"
              placeholder="Find file…"
              value={name}
              onChange={(e) => Name(e.currentTarget.value)}
            />
            {matching.map((k) =>
              action(k, () => {
                if (mode === "swap" && active)
                  updateNode(active, { file: k, subpath: undefined });
                else add("file", k, loc, menu.drawn);
              }),
            )}
            {!matching.length && <p>No matching files</p>}
          </>
        )}
        {mode === "pinview" && active?.file && (
          <>
            {action("Show default view", () =>
              updateNode(active, { subpath: undefined }),
            )}
            {baseViews(active.file, v).map((label) =>
              action(label, () => updateNode(active, { subpath: "#" + label })),
            )}
          </>
        )}
        {mode === "section" && active && (
          <>
            {action("Show entire file", () =>
              updateNode(active, { subpath: undefined }),
            )}
            {sections(v[active.file!] || "").map((part, i) => (
              <button
                key={i}
                onClick={() => {
                  updateNode(active, { subpath: part.path });
                  show("");
                }}
              >
                {part.path}
              </button>
            ))}
          </>
        )}
        {active && (mode === "convert" || mode === "change-url") && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (mode === "convert") void convert(active);
              else if (/^https?:\/\//i.test(name)) {
                updateNode(active, { url: name });
                show("");
              } else Message("Enter an HTTP or HTTPS address.");
            }}
          >
            <input
              required
              autoFocus
              type={mode === "convert" ? "text" : "url"}
              aria-label={mode === "convert" ? "New note path" : "Web address"}
              value={name}
              onChange={(e) => Name(e.target.value)}
            />
            <button disabled={creating}>Save</button>
          </form>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    );
  }

  const marquee = box || menu?.drawn;
  const wireFrom = wire && nodes.get(wire.from);
  return (
    <div
      ref={root}
      className={"board cv " + (locked ? "locked" : "")}
      tabIndex={0}
      style={{
        backgroundPosition: p.x + "px " + p.y + "px",
        backgroundSize:
          Math.max(9, 24 * p.z) + "px " + Math.max(9, 24 * p.z) + "px",
      }}
      role="region"
      aria-label="Canvas"
      aria-description="Tab to select a card, Enter to edit, Shift F10 for actions. Hold Space to pan."
      onCopy={clipboard}
      onCut={clipboard}
      onPaste={clipboard}
      onContextMenu={(e) => {
        if ((e.target as Element).closest("input,textarea:focus,.cvTool"))
          return;
        e.preventDefault();
        abortGesture();
        selectionMenu(e.target as Element, e.clientX, e.clientY);
      }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onLostPointerCapture={onEnd}
      onKeyDown={keys}
      onKeyUp={(e) => {
        if (e.code === "Space") space.current = false;
      }}
      onBlur={() => (space.current = false)}
      onDoubleClick={(e) => {
        const target = document.elementFromPoint(e.clientX, e.clientY);
        if (!target) return;
        const n = target.closest("[data-card]");
        if (n && !locked) {
          if (target.closest("a,button,textarea:focus,input,video,audio"))
            return;
          const node = nodes.get(n.getAttribute("data-card")!);
          if (node) focusCard(node);
          return;
        }
        if (!target.closest("[data-edge],.cvTool,button,input,select"))
          add("text", "", world(e));
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (e.dataTransfer.types.includes("application/x-slate-list"))
          e.dataTransfer.dropEffect = locked ? "none" : "copy";
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (locked) return;
        if (e.dataTransfer.getData("application/x-slate-create-card"))
          return add("text", "", world(e));
        let files: string[] = [];
        try {
          const list = JSON.parse(
            e.dataTransfer.getData("application/x-slate-list"),
          );
          if (Array.isArray(list))
            files = list.filter(
              (path) =>
                typeof path === "string" &&
                (Object.hasOwn(v, path) || attachments.includes(path)),
            );
        } catch {}
        if (files.length > 1) {
          const pos = world(e),
            cols = Math.ceil(Math.sqrt(files.length)),
            rows = Math.ceil(files.length / cols),
            added = files.map((file, i) => ({
              type: "file",
              id: unique(),
              width: 330,
              height: 210,
              file,
              x: Math.round(pos.x - 165 + ((i % cols) - (cols - 1) / 2) * 365),
              y: Math.round(
                pos.y - 105 + (Math.floor(i / cols) - (rows - 1) / 2) * 245,
              ),
            }));
          commit({ ...doc, nodes: [...doc.nodes, ...added] });
          clear();
          Sel(added.map((n) => n.id));
          return;
        }
        const file = e.dataTransfer.getData("application/x-slate-path");
        if (file && (Object.hasOwn(v, file) || attachments.includes(file)))
          add("file", file, world(e));
        else {
          const txt = e.dataTransfer.getData("text/plain");
          if (txt)
            add(/^https?:\/\//i.test(txt) ? "link" : "text", txt, world(e));
        }
      }}
    >
      <div
        className="cvWorld"
        style={{
          transform:
            "translate(" + p.x + "px," + p.y + "px) scale(" + p.z + ")",
        }}
      >
        <svg width="1" height="1" className="cvWires">
          <defs>
            <marker
              id={markerId}
              markerWidth="7"
              markerHeight="7"
              refX="6.5"
              refY="3.5"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L7,3.5 L0,7 Z" fill="context-stroke" />
            </marker>
          </defs>
          {board.edges.map((e) => {
            const a = nodes.get(e.fromNode),
              b = nodes.get(e.toNode);
            if (!a || !b) return null;
            const { d, x, y } = curve(a, b, e.fromSide, e.toSide);
            return (
              <g
                key={e.id}
                data-edge={e.id}
                onPointerDown={(ev) => {
                  if (
                    locked ||
                    space.current ||
                    ev.button === 1 ||
                    ev.pointerType === "touch" ||
                    (ev.target as Element).closest("[data-end]")
                  )
                    return;
                  ev.stopPropagation();
                  if (!(ev.target as Element).closest("input"))
                    root.current?.focus();
                  E(e.id);
                  Sel([]);
                }}
                onDoubleClick={(ev) => {
                  ev.stopPropagation();
                  if (!locked) Edit(e.id);
                }}
              >
                <path
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(15, 9 / p.z)}
                  className="cvTarget"
                />
                <path
                  d={d}
                  stroke={edge === e.id ? "var(--accent)" : palette(e.color)}
                  strokeWidth={edge === e.id ? 3 : 2}
                  fill="none"
                  pointerEvents="none"
                  markerStart={
                    e.fromEnd === "arrow" ? "url(#" + markerId + ")" : undefined
                  }
                  markerEnd={
                    e.toEnd === "none" ? undefined : "url(#" + markerId + ")"
                  }
                />
                {edge === e.id &&
                  !locked &&
                  (["from", "to"] as const).map((side) => {
                    const p1 =
                      side === "from"
                        ? point(a, e.fromSide || toward(a, b), 18 / p.z)
                        : point(b, e.toSide || toward(b, a), 18 / p.z);
                    return (
                      <circle
                        key={side}
                        data-end={side}
                        cx={p1.x}
                        cy={p1.y}
                        r={6 / p.z}
                        strokeWidth={2 / p.z}
                      >
                        <title>Drag to move or disconnect</title>
                      </circle>
                    );
                  })}
                {editing === e.id ? (
                  <foreignObject x={x - 100} y={y - 20} width="200" height="40">
                    <input
                      autoFocus
                      aria-label="Edge label"
                      defaultValue={e.label}
                      onBlur={(ev) => {
                        if (ev.target.value !== e.label)
                          updateEdge(e, { label: ev.target.value });
                        Edit("");
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === "Enter") ev.currentTarget.blur();
                        if (ev.key === "Escape") {
                          ev.currentTarget.value = e.label || "";
                          ev.currentTarget.blur();
                        }
                      }}
                    />
                  </foreignObject>
                ) : (
                  e.label && (
                    <text x={x} y={y} dy=".35em" textAnchor="middle">
                      {e.label}
                    </text>
                  )
                )}
              </g>
            );
          })}
          {wire && wireFrom && (
            <path
              stroke="var(--accent)"
              strokeWidth={2}
              fill="none"
              d={
                curve(wireFrom, { ...wire.to, width: 0, height: 0 }, wire.side)
                  .d
              }
            />
          )}
        </svg>
        {board.nodes.map((n) => (
          <div
            key={n.id}
            data-card={n.id}
            className={
              "cvCard cv-" +
              n.type +
              " " +
              (selected.includes(n.id) ? "picked" : "")
            }
            style={
              {
                left: n.x,
                top: n.y,
                width: n.width,
                height: n.height,
                "--cv": n.color ? palette(n.color) : "var(--line)",
              } as React.CSSProperties
            }
          >
            {n.type === "group" ? (
              <>
                {n.background && (
                  <LocalMedia
                    key={n.background}
                    file={n.background}
                    background={n.backgroundStyle || "cover"}
                  />
                )}
                <div
                  className="cvLabel"
                  onDoubleClick={() => !locked && Edit(n.id)}
                >
                  {editing === n.id ? (
                    <input
                      autoFocus
                      aria-label="Group name"
                      value={n.label || ""}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") Edit("");
                      }}
                      onBlur={() => Edit("")}
                      onChange={(e) => updateNode(n, { label: e.target.value })}
                    />
                  ) : (
                    n.label || "Group"
                  )}
                </div>
              </>
            ) : n.type === "text" ? (
              <div
                className="cvText"
                onDoubleClick={(e) =>
                  !locked && e.currentTarget.querySelector("textarea")?.focus()
                }
              >
                <textarea
                  tabIndex={-1}
                  readOnly={locked}
                  aria-label="Card text"
                  placeholder="Type something…"
                  value={n.text || ""}
                  onChange={(e) => updateNode(n, { text: e.target.value })}
                />
                <CardMarkdown text={n.text || ""} v={v} />
              </div>
            ) : n.type === "file" && n.file ? (
              /\.(png|webp|jpe?g|gif|avif|mp3|wav|m4a|flac|ogg|webm|mov|mp4|ogv)$/i.test(
                n.file,
              ) ? (
                <LocalMedia key={n.file} file={n.file} />
              ) : (
                <>
                  <button
                    className="cvTitle"
                    disabled={
                      !Object.hasOwn(v, n.file) && !attachments.includes(n.file)
                    }
                    onClick={() => open(n.file!)}
                  >
                    <FileText />
                    {title(n.file)}
                    {n.subpath}
                  </button>
                  <div className="cvCopy">
                    {editing === n.id &&
                    Object.hasOwn(v, n.file) &&
                    /\.md$/i.test(n.file) ? (
                      <textarea
                        autoFocus
                        aria-label="Note content"
                        value={v[n.file]}
                        onChange={(e) => edit(n.file!, e.target.value)}
                        onBlur={() => Edit("")}
                      />
                    ) : /\.base$/i.test(n.file) ? (
                      <BaseCard
                        node={n}
                        v={v}
                        files={attachments}
                        open={open}
                      />
                    ) : Object.hasOwn(v, n.file) ? (
                      <CardMarkdown
                        text={excerpt(v[n.file], n.subpath)}
                        v={v}
                        path={n.file}
                      />
                    ) : (
                      n.file
                    )}
                  </div>
                </>
              )
            ) : n.type === "link" && n.url && /^https?:\/\//i.test(n.url) ? (
              <a href={n.url} target="_blank" rel="noopener noreferrer">
                <ExternalLink />
                {n.url}
              </a>
            ) : (
              <div>{n.type}</div>
            )}
            {!locked &&
              (Object.keys(dirs) as Side[]).map((d) => (
                <div
                  key={d}
                  data-handle={d}
                  className="cvHandle"
                  title="Drag to connect"
                />
              ))}
            {!locked &&
              selected.includes(n.id) &&
              ["nw", "ne", "sw", "se", "w", "e", "s", "n"].map((d) => (
                <div key={d} data-resize={d} className={"cvResize " + d} />
              ))}
          </div>
        ))}
        {marquee && (
          <div
            className="cvMarquee"
            style={{
              width: marquee.width,
              height: marquee.height,
              left: marquee.x,
              top: marquee.y,
            }}
          />
        )}
      </div>
      {guides.x != null && (
        <div
          className="cvGuide cvVertical"
          style={{ left: p.x + guides.x * p.z }}
        />
      )}
      {guides.y != null && (
        <div
          className="cvGuide cvHorizontal"
          style={{ top: p.y + guides.y * p.z }}
        />
      )}
      <div className="cvAnnounce" role="status">
        {line
          ? "Connection " + (line.label || "selected")
          : active
            ? "Selected " +
              (active.label ||
                active.file ||
                active.text?.slice(0, 90) ||
                active.url ||
                active.type)
            : chosen.length
              ? chosen.length + " cards selected"
              : ""}
      </div>
      <div className="cvTool cvRight" role="group" aria-label="Canvas controls">
        <button
          title="Canvas options"
          aria-label="Canvas options"
          onClick={() => {
            lastPoint.current = null;
            show(menu ? "" : "canvas");
          }}
        >
          <Settings2 />
        </button>
        <button
          title="Undo"
          disabled={locked || !undo.current.length}
          onClick={() => history()}
        >
          <Undo2 />
        </button>
        <button
          title="Redo"
          disabled={locked || !redo.current.length}
          onClick={() => history(true)}
        >
          <Redo2 />
        </button>
        <hr />
        <CanvasZoom scale={p.z} zoom={zoom} fit={() => fit()} />
        <hr />
        <button
          title={locked ? "Unlock" : "Lock"}
          onClick={() => {
            clear();
            SetLocked(!locked);
          }}
        >
          {locked ? <Lock /> : <Unlock />}
        </button>
      </div>
      {!locked && (
        <div className="cvTool cvBottom" role="group" aria-label="Canvas tools">
          <Button
            size="sm"
            className="cvAdd"
            draggable
            onDragStart={(e) =>
              e.dataTransfer.setData("application/x-slate-create-card", "text")
            }
            onClick={() => add()}
          >
            <Plus />
            Card
          </Button>
          <CanvasPicker
            files={Object.keys(v).filter((k) => /\.(md|base)$/i.test(k))}
            onSelect={(file) => add("file", file)}
          />
          {attachments.length > 0 && (
            <CanvasPicker
              media
              files={attachments}
              onSelect={(file) => add("file", file)}
            />
          )}
          <span className="cvRule" aria-hidden="true" />
          <button
            title="Select multiple"
            aria-label="Select multiple"
            aria-pressed={selectMode}
            onClick={() => Multi(!selectMode)}
          >
            <MousePointer2 />
          </button>
          <button
            title="Add web link"
            aria-pressed={url !== null}
            onClick={() => U(url === null ? "" : null)}
          >
            <Link2 />
          </button>
        </div>
      )}
      {url !== null && (
        <form
          className="cvTool cvURL"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^https?:\/\//i.test(url)) {
              add("link", url);
              U(null);
            }
          }}
        >
          <input
            autoFocus
            type="url"
            pattern="https?://.+"
            required
            value={url}
            onChange={(e) => U(e.target.value)}
            placeholder="https://"
          />
          <button aria-label="Insert web link">
            <CornerDownLeft />
          </button>
        </form>
      )}
      {!locked && (chosen.length > 0 || line) && (
        <div className="cvTool cvTop" role="group" aria-label="Selection tools">
          <button
            title="More actions"
            aria-label="Selection actions"
            onClick={() => show(menu ? "" : line ? "edge" : "cards")}
          >
            <MoreHorizontal />
          </button>
          {(chosen.length > 1 || active?.type === "group") && (
            <button
              title="Align"
              aria-label="Align"
              onClick={() => show("align")}
            >
              <AlignStartVertical />
            </button>
          )}
          {active && (
            <button title="Edit card" onClick={() => focusCard(active)}>
              <SquarePen />
            </button>
          )}
          {chosen.length > 0 && (
            <button title="Zoom to selection" onClick={fitSelected}>
              <Scan />
            </button>
          )}
          <button title="Default color" onClick={() => recolor()}>
            <span className="cvDot" />
          </button>
          {colors.map((c, i) => (
            <button
              key={c}
              title={"Color " + (i + 1)}
              onClick={() => recolor(String(i + 1))}
            >
              <span className="cvDot" style={{ background: c }} />
            </button>
          ))}
          {line ? (
            <>
              <button
                title="Reverse connection"
                onClick={() =>
                  updateEdge(line, {
                    fromNode: line.toNode,
                    toNode: line.fromNode,
                    fromSide: line.toSide,
                    toSide: line.fromSide,
                  })
                }
              >
                <FlipHorizontal2 />
              </button>
              <button
                title="Toggle arrow"
                onClick={() =>
                  updateEdge(line, {
                    toEnd: line.toEnd === "none" ? "arrow" : "none",
                  })
                }
              >
                <ArrowRight />
              </button>
              <button title="Edit label" onClick={() => Edit(line.id)}>
                Label
              </button>
            </>
          ) : (
            <>
              <button title="Group selection" onClick={group}>
                <Group />
              </button>
              <button title="Duplicate" onClick={duplicate}>
                <Copy />
              </button>
            </>
          )}
          <label className="cvColor" title="Custom color">
            <Palette />
            <input
              aria-label="Custom color"
              type="color"
              value={
                palette(line?.color || active?.color).startsWith("#")
                  ? palette(line?.color || active?.color)
                  : "#a88bfa"
              }
              onChange={(e) => recolor(e.target.value)}
            />
          </label>
          <button title="Delete selection" onClick={() => remove()}>
            <Trash2 />
          </button>
        </div>
      )}
      {actionsMenu()}
      {!doc.nodes.length && !locked && (
        <div className="cvHint">
          <Layers aria-hidden="true" />
          <strong>Start your canvas</strong>
          <span className="cvMouseHint">Double-click to add a card</span>
          <span className="cvTouchHint">Tap + Card to get started</span>
        </div>
      )}
    </div>
  );
}
