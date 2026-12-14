import { isChat } from "./ui/chatBook";
import { preferences as scopedStorage } from "./account";
import { middleClose } from "./tabMouse";
// Keep every pane at a stable React position. The split tree determines
// geometry only, so subdividing a neighbour preserves editor focus and undo.
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { File, GitFork, LayoutPanelLeft, X, Sparkles } from "lucide-react";
import "./dock.css";

export type DockHandle = {
  promoteSibling: () => { tabs: string[]; active: string } | undefined;
  rename: (map: Map<string, string>) => void;
  remove: (key: string) => void;
  has: (key: string) => boolean;
  focus: (key: string) => boolean;
  openInSibling: (element: HTMLElement, key: string) => void;
  split: (key: string, beside?: string) => void;
};
type Props = {
  controller: React.MutableRefObject<DockHandle | null>;
  onDismiss: (key: string) => void;
  scope: string;
  disabled: boolean;
  valid: (key: string) => boolean;
  tools: (
    active: string,
    tabs: string[],
    select: (k: string) => void,
    restore: () => void,
    open: (k: string) => void,
    dismiss: () => void,
    rightEdge: boolean,
  ) => ReactNode;
  render: (key: string) => ReactNode;
  label: (key: string) => string;
  onMoveOut: (key: string, source?: string) => void;
  onMoveIn: (key: string, source?: string, before?: string) => void;
  children: ReactNode;
};
type Leaf = { id: string; tabs: string[]; active: string };
type Split = {
  id: string;
  axis: "x" | "y";
  ratio: number;
  first: Tree;
  second: Tree;
};
type Tree = Leaf | Split;
type Box = { x: number; y: number; w: number; h: number };
type Edge = "left" | "right" | "top" | "bottom" | "center";
const blank: Leaf = { id: "main", tabs: [], active: "" };
const prefix = "application/x-slate-";
const pane = prefix + "dock",
  tab = prefix + "tab",
  panel = prefix + "panel",
  side = prefix + "side",
  path = prefix + "path";
const clamp = (n: number) => Math.max(0.1, Math.min(0.9, n));
const store = (scope: string) => "slate:dock:" + scope;
const uid = () => crypto.randomUUID();
const style = ({ x, y, w, h }: Box) => ({
  left: x + "%",
  top: y + "%",
  width: w + "%",
  height: h + "%",
});

function read(scope: string): Tree {
  try {
    const ids = new Set<string>(),
      keys = new Set<string>();
    const parse = (t: Tree): Tree => {
      if (
        !t ||
        typeof t.id !== "string" ||
        !t.id ||
        ids.has(t.id) ||
        ids.size >= 63
      )
        throw Error();
      ids.add(t.id);
      if (t.id === "main") return blank;
      if ("axis" in t) {
        if (!["x", "y"].includes(t.axis) || !Number.isFinite(t.ratio))
          throw Error();
        return {
          id: t.id,
          axis: t.axis,
          ratio: clamp(t.ratio),
          first: parse(t.first),
          second: parse(t.second),
        };
      }
      if (!Array.isArray(t.tabs) || !t.tabs.length || t.tabs.length > 256)
        throw Error();
      for (const key of t.tabs) {
        if (typeof key !== "string" || !key || keys.has(key)) throw Error();
        keys.add(key);
      }
      return {
        id: t.id,
        tabs: t.tabs,
        active: t.tabs.includes(t.active) ? t.active : t.tabs[0],
      };
    };
    const tree = parse(
      JSON.parse(scopedStorage.getItem(store(scope)) || "null"),
    );
    return ids.has("main") ? tree : blank;
  } catch {
    return blank;
  }
}

function prune(tree: Tree, keep: (key: string) => boolean): Tree | null {
  if ("axis" in tree) {
    const first = prune(tree.first, keep),
      second = prune(tree.second, keep);
    if (!first || !second) return first || second;
    return first === tree.first && second === tree.second
      ? tree
      : { ...tree, first, second };
  }
  if (tree.id === "main") return tree;
  const tabs = tree.tabs.filter(keep);
  if (!tabs.length) return null;
  if (tabs.length === tree.tabs.length) return tree;
  return {
    ...tree,
    tabs,
    active: tabs.includes(tree.active) ? tree.active : tabs[tabs.length - 1],
  };
}
function update(t: Tree, id: string, fn: (node: Tree) => Tree): Tree {
  if (t.id === id) return fn(t);
  return "axis" in t
    ? { ...t, first: update(t.first, id, fn), second: update(t.second, id, fn) }
    : t;
}
function geometry(t: Tree) {
  const leaves: { node: Leaf; box: Box }[] = [],
    splits: { node: Split; box: Box }[] = [];
  function arrange(node: Tree, box: Box) {
    if (!("axis" in node)) {
      leaves.push({ node, box });
      return;
    }
    splits.push({ node, box });
    const { x, y, w, h } = box,
      dx = w * node.ratio,
      dy = h * node.ratio;
    arrange(
      node.first,
      node.axis === "x" ? { ...box, w: dx } : { ...box, h: dy },
    );
    arrange(
      node.second,
      node.axis === "x"
        ? { ...box, x: x + dx, w: w - dx }
        : { ...box, y: y + dy, h: h - dy },
    );
  }
  arrange(t, { x: 0, y: 0, w: 100, h: 100 });
  return { leaves, splits };
}
function dropArea(
  el: HTMLElement,
  e: Pick<DragEvent, "clientX" | "clientY">,
  header: boolean,
) {
  const { left, top, width: w, height: h } = el.getBoundingClientRect();
  const x = (e.clientX - left) / w,
    y = (e.clientY - top) / h;
  const choices: [Edge, number][] = [
    ["left", x],
    ["right", 1 - x],
    ["top", y],
    ["bottom", 1 - y],
  ];
  const [edge, distance] = choices.sort((a, b) => a[1] - b[1])[0];
  return header || distance > 0.25 ? "center" : edge;
}

export default function Dock(props: Props) {
  return <Layout key={props.scope} {...props} />;
}

function Layout({
  disabled,
  controller,
  onDismiss,
  scope,
  valid,
  label,
  tools,
  render,
  onMoveOut,
  onMoveIn,
  children,
}: Props) {
  const [saved, set] = useState(() => read(scope));
  const layout = prune(saved, valid) ?? blank;
  const { leaves, splits } = geometry(disabled ? blank : layout);
  const root = useRef<HTMLDivElement>(null);
  const [preview, show] = useState<{ id: string; edge: Edge; box: Box } | null>(
    null,
  );
  const [resizing, resize] = useState("");
  const selected = JSON.stringify(
    leaves.map(({ node }) => [node.id, node.active]),
  );
  useEffect(() => {
    root.current
      ?.querySelectorAll(".dock-tab.current")
      .forEach((el) =>
        el.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
  }, [selected]);
  useEffect(() => {
    if (saved !== layout) set(layout);
    try {
      scopedStorage.setItem(store(scope), JSON.stringify(layout));
    } catch {
      /* Layout remains in memory. */
    }
  }, [scope, saved, layout]);
  useEffect(() => {
    const clear = () => show(null);
    window.addEventListener("dragend", clear, true);
    window.addEventListener("drop", clear, true);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("dragend", clear, true);
      window.removeEventListener("drop", clear, true);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const remove = (key: string) => set(prune(layout, (k) => k !== key) ?? blank);
  function activate(id: string, key: string) {
    set(
      update(layout, id, (node) =>
        "tabs" in node ? { ...node, active: key } : node,
      ),
    );
  }
  function move(
    target: Leaf,
    edge: Edge,
    key: string,
    source: string,
    sibling?: HTMLElement,
    before?: string,
  ) {
    if (!valid(key)) return;
    const fromMain = [side, tab, panel].includes(source);
    const here = target.tabs.includes(key);
    if (here && (edge === "center" || target.tabs.length === 1)) {
      activate(target.id, key);
      if (fromMain) onMoveOut(key, source);
      return;
    }
    let rest = prune(layout, (k) => k !== key) ?? blank;
    if (sibling && root.current) {
      const original = target.active;
      if (original === key) return;
      rest = prune(rest, (k) => k !== original) ?? blank;
      const vertical = sibling.parentElement?.classList.contains("vertical");
      const dimension = vertical ? "height" : "width";
      const current =
        (splits.length
          ? root.current
          : root.current.querySelector('[data-pane="main"] > *')
        )?.getBoundingClientRect()[dimension] ?? 0;
      const next = sibling.getBoundingClientRect()[dimension];
      rest = {
        id: uid(),
        axis: vertical ? "y" : "x",
        ratio: current + next ? clamp(current / (current + next)) : 0.5,
        first: rest,
        second: target,
      };
    }
    if (target.id === "main" && edge === "center") {
      set(rest);
      onMoveIn(key, source, before);
      return;
    }
    if (geometry(rest).leaves.length + (edge === "center" ? 0 : 1) > 32) return;
    if (edge === "center" && target.tabs.length >= 256) return;
    set(
      update(rest, target.id, (node) => {
        if (!("tabs" in node)) return node;
        if (edge === "center") {
          const next = node.tabs.slice();
          next.splice(
            before && next.includes(before)
              ? next.indexOf(before)
              : next.length,
            0,
            key,
          );
          return { ...node, tabs: next, active: key };
        }
        const leaf: Leaf = { id: uid(), tabs: [key], active: key };
        const firstEdge = edge === "left" || edge === "top";
        return {
          id: uid(),
          axis: edge === "left" || edge === "right" ? "x" : "y",
          ratio: 0.5,
          first: firstEdge ? leaf : node,
          second: firstEdge ? node : leaf,
        };
      }),
    );
    if (sibling) onMoveOut(target.active, panel);
    if (fromMain) onMoveOut(key, source);
  }
  useEffect(() => {
    controller.current = {
      remove,
      promoteSibling() {
        if (disabled || !("axis" in layout)) return;
        // Replace the empty leaf's parent with its sibling. Transfer just the
        // nearest tab group to main and retain every nested split and ratio.
        let promoted: Leaf | undefined;
        function collapse(node: Tree): Tree {
          if (!("axis" in node)) return node;
          if (node.first.id === "main" || node.second.id === "main") {
            const after = node.first.id === "main";
            const sibling = after ? node.second : node.first;
            let target = sibling;
            while ("axis" in target)
              target = after ? target.first : target.second;
            promoted = target;
            return update(sibling, target.id, () => blank);
          }
          return {
            ...node,
            first: collapse(node.first),
            second: collapse(node.second),
          };
        }
        const next = collapse(layout);
        if (promoted) set(next);
        return promoted;
      },
      rename(map) {
        const mapped = (key: string) => map.get(key) ?? key;
        function remap(t: Tree): Tree {
          if ("axis" in t)
            return { ...t, first: remap(t.first), second: remap(t.second) };
          return { ...t, tabs: t.tabs.map(mapped), active: mapped(t.active) };
        }
        set(remap);
      },
      has: (key) => leaves.some((l) => l.node.tabs.includes(key)),
      focus(key) {
        const leaf = leaves.find((l) => l.node.tabs.includes(key));
        if (!leaf) return false;
        activate(leaf.node.id, key);
        return true;
      },
      openInSibling(element, key) {
        const current = element.dataset.dockTarget;
        if (!current || current === key || !element.isConnected) return;
        move(
          { id: uid(), tabs: [current], active: current },
          "center",
          key,
          "quick",
          element,
        );
      },
      split(key, beside) {
        const here = leaves.find((l) => l.node.tabs.includes(key));
        if (here) {
          activate(here.node.id, key);
          return;
        }
        move(
          leaves.find((l) => beside && l.node.tabs.includes(beside))?.node ||
            blank,
          "right",
          key,
          "command",
        );
      },
    };
    return () => {
      controller.current = null;
    };
  });
  // Existing graph and editor splits keep their original sizing and shortcuts.
  // Promote them into this tree only when a tab is dropped on their surface.
  useEffect(() => {
    const area = root.current?.parentElement;
    if (!area || disabled) return;
    function receive(e: globalThis.DragEvent) {
      if (!(e.target instanceof Element)) return;
      const sibling = e.target.closest<HTMLElement>("[data-dock-target]");
      const key = sibling?.dataset.dockTarget;
      const data = e.dataTransfer;
      if (
        !sibling ||
        sibling.parentElement !== area ||
        !key ||
        !valid(key) ||
        !data
      )
        return;
      const mime = [pane, tab, panel, side, path].find((k) =>
        data.types.includes(k),
      );
      if (!mime) return;
      if (e.type === "dragleave") {
        if (
          !(e.relatedTarget instanceof Node) ||
          !sibling.contains(e.relatedTarget)
        )
          show(null);
        return;
      }
      if (data.types.includes(path) && e.target.closest(".sc-body,.sc-bottom")) {
        show(null);
        return;
      }
      const edge = dropArea(sibling, e, !!e.target.closest(".bar"));
      if (
        mime === path &&
        (e.target.closest(".cm-editor,.board") ||
          (edge === "center" &&
            e.target.closest(".scroll.view-content:has(.cm-editor)")))
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "drop") {
        const incoming = data.getData(mime);
        if (incoming && incoming !== key)
          move(
            { id: uid(), tabs: [key], active: key },
            edge,
            incoming,
            mime,
            sibling,
          );
        show(null);
        return;
      }
      draw(sibling, "existing:" + key, edge);
    }
    const events = ["dragover", "dragleave", "drop"] as const;
    for (const t of events) area.addEventListener(t, receive, true);
    return () => {
      for (const t of events) area.removeEventListener(t, receive, true);
    };
  });
  function drag(e: DragEvent<HTMLDivElement>, target: Leaf, drop = false) {
    if (disabled) return;
    const mime = [pane, tab, panel, side, path].find((k) =>
      e.dataTransfer.types.includes(k),
    );
    if (!mime) return;
    if (e.dataTransfer.types.includes(path) &&
        (e.target as Element).closest(".sc-body,.sc-bottom")) {
      show(null);
      return;
    }
    const main = target.id === "main";
    const el = (
      main ? e.currentTarget.firstElementChild : e.currentTarget
    ) as HTMLElement | null;
    if (!el) return;
    const header = !!(e.target as Element).closest(".bar");
    // The main tab strip has its own drag reorder handler.
    if (main && header && mime === tab) {
      show(null);
      return;
    }
    const edge = dropArea(el, e, header);
    // Explorer drops in the middle of a canvas or an editable line keep
    // the destination's native card/link insertion instead of changing panes.
    const insertion =
      mime === path &&
      ((e.target as Element).closest(".board,.cm-editor,.explorer") ||
        (edge === "center" &&
          (e.target as Element).closest(
            ".scroll.view-content:has(.cm-editor)",
          )));
    if (insertion || (edge === "center" && main && mime === tab)) {
      show(null);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    if (drop) {
      const key = e.dataTransfer.getData(mime);
      const over = (e.target as Element).closest<HTMLElement>(".dock-tab")
        ?.dataset.key;
      if (
        mime === pane &&
        over &&
        key !== over &&
        target.tabs.includes(key) &&
        target.tabs.includes(over)
      ) {
        const tabs = target.tabs.filter((t) => t !== key);
        tabs.splice(target.tabs.indexOf(over), 0, key);
        set(
          update(layout, target.id, () => ({ ...target, tabs, active: key })),
        );
      } else if (key) {
        const over = (e.target as Element).closest<HTMLElement>(".tab");
        const at =
          over &&
          (e.clientX < over.getBoundingClientRect().left + over.offsetWidth / 2
            ? over
            : over.nextElementSibling);
        move(
          target,
          edge,
          key,
          mime,
          undefined,
          (at as HTMLElement)?.dataset.key,
        );
      }
      show(null);
      return;
    }
    const strip = (e.target as Element).closest<HTMLElement>(".dock-tabs");
    if (strip) {
      const rect = strip.getBoundingClientRect();
      strip.scrollLeft +=
        e.clientX < rect.left + 20 ? -14 : e.clientX > rect.right - 20 ? 14 : 0;
    }
    draw(el, target.id, edge);
  }
  function draw(el: HTMLElement, id: string, edge: Edge) {
    const r = el.getBoundingClientRect();
    show((prev) =>
      prev?.id === id && prev.edge === edge
        ? prev
        : {
            id,
            edge,
            box: { x: r.left, y: r.top, w: r.width, h: r.height },
          },
    );
  }
  function setRatio(id: string, n: number) {
    set((t) =>
      update(t, id, (node) =>
        "axis" in node ? { ...node, ratio: clamp(n) } : node,
      ),
    );
  }
  return (
    <div
      ref={root}
      className={
        "dock-root" +
        (splits.length ? " dock-active" : "") +
        (resizing ? " dock-resizing" : "")
      }
    >
      {leaves.map(({ node, box }) => (
        <div
          key={node.id}
          data-pane={node.id}
          data-edge-right={(box.x + box.w >= 99.99 && box.y === 0) || undefined}
          className="dock-cell"
          style={style(box)}
          onDragOverCapture={(e) => drag(e, node)}
          onDropCapture={(e) => drag(e, node, true)}
          onDragLeave={(e) => {
            if (
              !(e.relatedTarget instanceof Node) ||
              !e.currentTarget.contains(e.relatedTarget)
            )
              show(null);
          }}
        >
          {node.id === "main" ? (
            children
          ) : (
            <>
              <div className="bar dock-bar">
                <div
                  className="dock-tabs"
                  role="tablist"
                  aria-label="Pane tabs"
                  onWheel={(e) => {
                    if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
                  }}
                >
                  {node.tabs.map((key) => {
                    const Icon =
                      key === ":graph"
                        ? GitFork
                        : isChat(key)
                          ? Sparkles
                          : key.startsWith(":")
                            ? LayoutPanelLeft
                            : File;
                    return (
                      <div
                        key={key}
                        role="tab"
                        title={key.startsWith(":") ? label(key) : key}
                        data-key={key}
                        aria-selected={node.active === key}
                        tabIndex={node.active === key ? 0 : -1}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(pane, key);
                          if (/\.md$/i.test(key)) e.dataTransfer.setData(path, key);
                          e.dataTransfer.effectAllowed = "copyMove";
                        }}
                        onClick={() => activate(node.id, key)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          const i = node.tabs.indexOf(key),
                            count = node.tabs.length;
                          const next: Record<string, number> = {
                            ArrowLeft: (i + count - 1) % count,
                            ArrowRight: (i + 1) % count,
                            Home: 0,
                            End: count - 1,
                          };
                          if (Object.hasOwn(next, e.key)) {
                            e.preventDefault();
                            const index = next[e.key];
                            const to = e.currentTarget.parentElement?.children[
                              index
                            ] as HTMLElement;
                            activate(node.id, node.tabs[index]);
                            to?.focus();
                          } else if (e.key === "Delete") {
                            e.preventDefault();
                            const to = (e.currentTarget.nextElementSibling ||
                              e.currentTarget
                                .previousElementSibling) as HTMLElement | null;
                            remove(key);
                            onDismiss(key);
                            to?.focus();
                          } else if (["Enter", " "].includes(e.key)) {
                            e.preventDefault();
                            activate(node.id, key);
                          }
                        }}
                        {...middleClose(() => {
                          remove(key);
                          onDismiss(key);
                        })}
                        className={
                          "dock-tab tab" +
                          (node.active === key ? " current" : "")
                        }
                      >
                        <Icon
                          className={Icon === GitFork ? "rotate" : undefined}
                        />
                        <span>{label(key)}</span>
                        <button
                          title="Close tab"
                          aria-label={"Close " + label(key)}
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(key);
                            onDismiss(key);
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    );
                  })}
                </div>
                {tools(
                  node.active,
                  node.tabs,
                  (k) => activate(node.id, k),
                  () => {
                    remove(node.active);
                    onMoveIn(node.active, "return");
                  },
                  (k) => move(node, "center", k, "quick"),
                  () => {
                    remove(node.active);
                    onDismiss(node.active);
                  },
                  box.x + box.w >= 99.99 && box.y === 0,
                )}
              </div>
              <div className="dock-body" key={node.active}>
                {render(node.active)}
              </div>
            </>
          )}
        </div>
      ))}
      {splits.map(({ node, box }) => {
        const x = node.axis === "x",
          pos = node.ratio;
        const rect = style(
          x
            ? { ...box, x: box.x + box.w * pos, w: 0 }
            : { ...box, y: box.y + box.h * pos, h: 0 },
        );
        return (
          <div
            key={node.id}
            tabIndex={0}
            className={"dock-grip dock-" + node.axis}
            role="separator"
            aria-label="Resize panes"
            aria-orientation={x ? "vertical" : "horizontal"}
            aria-valuenow={Math.round(pos * 100)}
            aria-valuemin={10}
            aria-valuemax={90}
            style={x ? { ...rect, width: 8 } : { ...rect, height: 8 }}
            onDoubleClick={() => setRatio(node.id, 0.5)}
            onKeyDown={(e) => {
              const d =
                e.key === (x ? "ArrowRight" : "ArrowDown")
                  ? 1
                  : e.key === (x ? "ArrowLeft" : "ArrowUp")
                    ? -1
                    : 0;
              if (d) {
                e.preventDefault();
                setRatio(node.id, pos + d * 0.03);
              }
            }}
            onPointerDown={(e) => {
              if (e.button === 0) {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                resize(node.id);
              }
            }}
            onPointerMove={(e) => {
              if (
                !root.current ||
                !e.currentTarget.hasPointerCapture(e.pointerId)
              )
                return;
              const r = root.current.getBoundingClientRect();
              const n = x
                ? (((e.clientX - r.left) / r.width) * 100 - box.x) / box.w
                : (((e.clientY - r.top) / r.height) * 100 - box.y) / box.h;
              if (Number.isFinite(n)) setRatio(node.id, n);
            }}
            onLostPointerCapture={() => resize("")}
          />
        );
      })}
      {preview && !disabled && (
        <div
          className="dock-preview"
          data-edge={preview.edge}
          style={{
            left: preview.box.x,
            top: preview.box.y,
            width: preview.box.w,
            height: preview.box.h,
          }}
        />
      )}
    </div>
  );
}
