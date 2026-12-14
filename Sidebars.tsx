import { isChat } from "./ui/chatBook";
import { preferences as scopedStorage } from "./account";
import { middleClose } from "./tabMouse";
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import * as I from "lucide-react";
import "./sidebars.css";

type Column = "left" | "right";
type Group = { tabs: string[]; active: string; weight: number; id: string };
type Layout = Record<Column, Group[]>;
const icons: Record<string, I.LucideIcon> = {
  ":Files": I.FolderClosed,
  ":Search": I.Search,
  ":Bookmarks": I.Bookmark,
  ":Backlinks": I.Link,
  ":AI chat": I.Sparkles,
  ":Outgoing links": I.Link2,
  ":Tags": I.Tags,
  ":Outline": I.List,
  ":Footnotes": I.Superscript,
  ":Properties": I.ListTree,
  ":graph": I.GitFork,
};
export const isTool = (k: string) =>
  Object.hasOwn(icons, k) &&
  k !== ":AI chat" &&
  k !== ":graph";
const home = (k: string): Column =>
  [":Files", ":Search", ":Bookmarks"].includes(k) ? "left" : "right";
const columns: Column[] = ["left", "right"];
const group = (tabs: string[], weight = 1): Group => ({
  tabs,
  active: tabs[0] || "",
  weight,
  id: crypto.randomUUID(),
});
const defaults = () =>
  Object.fromEntries(
    columns.map((col) => [
      col,
      [
        group(
          Object.keys(icons).filter(
            (k) => (isTool(k) || k === ":AI chat") && home(k) === col,
          ),
        ),
      ],
    ]),
  ) as Layout;
function load(key: string): Layout {
  try {
    const data = JSON.parse(scopedStorage.getItem(key) || "null");
    const seen = new Set();
    for (const c of columns) {
      if (!Array.isArray(data[c]) || data[c].length > 32) throw Error();
      for (const g of data[c]) {
        if (
          !Array.isArray(g.tabs) ||
          typeof g.id !== "string" ||
          !Number.isFinite(g.weight) ||
          g.weight <= 0 ||
          !g.tabs.every((k: unknown) => typeof k === "string")
        )
          throw Error();
        for (const k of g.tabs) {
          if (seen.has(k)) throw Error();
          seen.add(k);
        }
      }
    }
    if (!data.chatTab && !seen.has(":AI chat") && data.right[0])
      data.right[0].tabs.splice(1, 0, ":AI chat");
    return data;
  } catch {
    return defaults();
  }
}
function without(l: Layout, k: string, keep?: string) {
  for (const c of columns)
    l[c] = l[c].filter((g) => {
      const i = g.tabs.indexOf(k);
      if (i >= 0) {
        g.tabs.splice(i, 1);
        if (g.active === k) g.active = g.tabs[i] || g.tabs.at(-1) || "";
      }
      return g.tabs.length || g.id === keep;
    });
}
const mime = ["side", "dock", "tab", "panel", "path"].map(
  (x) => "application/x-slate-" + x,
);
type Options = {
  scope: string;
  phone: boolean;
  valid: (k: string) => boolean;
  enabled: (name: string) => boolean;
  label: (k: string) => string;
  open: (col: Column, k: string) => void;
  from: (k: string, type: string) => void;
  moveMain: (k: string) => void;
};
export function useSidebars({
  scope,
  phone,
  valid,
  enabled,
  label,
  open,
  from,
  moveMain,
}: Options) {
  const key = "slate:sidebars:" + scope;
  const [saved, set] = useState(() => ({ key, data: load(key) }));
  const layout = saved.key === key ? saved.data : load(key);
  const [dragging, setDragging] = useState(false);
  const [hint, preview] = useState<{
    col: Column;
    id: string;
    edge: string;
    before?: string;
  }>();
  useEffect(() => {
    if (saved.key !== key) set({ key, data: load(key) });
  }, [key]);
  useEffect(() => {
    const start = (e: globalThis.DragEvent) =>
      setDragging(mime.some((t) => e.dataTransfer?.types.includes(t)));
    const clear = () => {
      preview(undefined);
      setDragging(false);
    };
    window.addEventListener("dragstart", start);
    window.addEventListener("blur", clear);
    window.addEventListener("dragend", clear, true);
    const afterDrop = () => window.setTimeout(clear, 0);
    window.addEventListener("drop", afterDrop, true);
    return () => {
      window.removeEventListener("dragstart", start);
      window.removeEventListener("blur", clear);
      window.removeEventListener("dragend", clear, true);
      window.removeEventListener("drop", afterDrop, true);
    };
  }, []);
  function change(fn: (l: Layout) => void) {
    set((prev) => {
      const data = structuredClone(prev.key === key ? prev.data : load(key));
      fn(data);
      return { key, data };
    });
  }
  useEffect(() => {
    if (saved.key === key)
      try {
        scopedStorage.setItem(
          key,
          JSON.stringify({ ...saved.data, chatTab: true }),
        );
      } catch {}
  }, [saved, key]);
  function groups(c: Column) {
    const list = layout[c]
      .map((g) => {
        const tabs = g.tabs.filter(
          (k) => valid(k) && (!isTool(k) || enabled(k.slice(1))),
        );
        return {
          ...g,
          tabs,
          active: tabs.includes(g.active) ? g.active : tabs[0],
        };
      })
      .filter((g) => g.tabs.length);
    return list.length
      ? list
      : [{ id: "empty", tabs: [], active: "", weight: 1 }];
  }
  function place(
    k: string,
    c: Column,
    id?: string,
    edge = "center",
    before?: string,
  ) {
    if (!valid(k)) return;
    change((l) => {
      const keep = l[c].find((g) => g.id === id);
      if (keep && keep.tabs.length === 1 && keep.active === k) return;
      if (keep && edge !== "center" && l[c].length >= 32) return;
      if (before === k && keep?.tabs.includes(k)) return;
      without(l, k, keep?.id);
      const dest = keep || l[c][0];
      if (!dest) {
        l[c].push(group([k]));
        return;
      }
      if (edge !== "center") {
        dest.weight /= 2;
        l[c].splice(
          l[c].indexOf(dest) + (edge === "bottom" ? 1 : 0),
          0,
          group([k], dest.weight),
        );
      } else {
        const i = before ? dest.tabs.indexOf(before) : -1;
        dest.tabs.splice(i < 0 ? dest.tabs.length : i, 0, k);
        dest.active = k;
      }
    });
    open(c, k);
  }
  function activate(k: string) {
    for (const c of columns) {
      const g = layout[c].find((g) => g.tabs.includes(k));
      if (g) {
        change((l) => {
          const next = l[c].find((x) => x.id === g.id);
          if (next) next.active = k;
        });
        open(c, k);
        return true;
      }
    }
    return false;
  }
  function remove(k: string) {
    change((l) => without(l, k));
  }
  function restore(k: string) {
    if (isTool(k)) place(k, home(k));
  }
  function rename(map: Map<string, string>) {
    change((l) => {
      for (const c of columns)
        for (const g of l[c]) {
          g.tabs = g.tabs.map((k) => map.get(k) || k);
          g.active = map.get(g.active) || g.active;
        }
    });
  }
  function drop(c: Column, g: Group, bar: boolean) {
    function handle(e: DragEvent<HTMLElement>) {
      if (phone) return;
      const type = mime.find((t) => e.dataTransfer.types.includes(t));
      if (!type) return;
      const el = e.target as Element;
      if (e.dataTransfer.types.includes("application/x-slate-path") &&
          el.closest(".sc-body,.sc-bottom")) {
        preview(undefined);
        return;
      }
      if (
        !bar &&
        type.endsWith("-path") &&
        el.closest(".explorer,.board,.cm-editor,.scroll:has(.cm-editor)")
      )
        return;
      e.stopPropagation();
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const box = e.currentTarget.getBoundingClientRect(),
        y = (e.clientY - box.top) / box.height;
      const edge = bar
        ? "center"
        : y < 0.25
          ? "top"
          : y > 0.75
            ? "bottom"
            : "center";
      const over = el.closest<HTMLElement>("[data-side-key]");
      const before =
        over &&
        e.clientX < over.getBoundingClientRect().left + over.offsetWidth / 2
          ? over.dataset.sideKey
          : (over?.nextElementSibling as HTMLElement)?.dataset.sideKey;
      if (e.type === "drop") {
        preview(undefined);
        const k = e.dataTransfer.getData(type);
        if (!valid(k) || (!bar && edge !== "center" && groups(c).length >= 32))
          return;
        if (!type.endsWith("-side")) from(k, type);
        place(k, c, g.id, edge, before);
      } else
        preview((prev) =>
          prev?.col === c &&
          prev.id === g.id &&
          prev.edge === edge &&
          prev.before === before
            ? prev
            : { col: c, id: g.id, edge, before },
        );
    }
    return {
      onDragOverCapture: handle,
      onDropCapture: handle,
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (
          !(e.relatedTarget instanceof Node) ||
          !e.currentTarget.contains(e.relatedTarget)
        )
          preview(undefined);
      },
    };
  }
  function strip(c: Column, g = groups(c)[0]) {
    return (
      <div
        className="side-strip"
        {...drop(c, g, true)}
        data-target={(hint?.col === c && hint.id === g.id) || undefined}
        onWheel={(e) => {
          if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        {g.tabs.map((k) => {
          const Icon =
            (isChat(k) ? I.Sparkles : icons[k]) ||
            (/\.canvas$/i.test(k)
              ? I.LayoutDashboard
              : /\.base$/i.test(k)
                ? I.Table2
                : I.FileText);
          return (
            <button
              key={k}
              draggable={!phone}
              data-side-key={k}
              data-before={hint?.before === k || undefined}
              aria-label={label(k)}
              title={label(k)}
              className={k === g.active ? "active" : ""}
              onDragStart={(e) => {
                e.dataTransfer.setData(mime[0], k);
                if (/\.md$/i.test(k))
                  e.dataTransfer.setData("application/x-slate-path", k);
                e.dataTransfer.effectAllowed = "copyMove";
              }}
              onClick={() => activate(k)}
              {...middleClose(() => remove(k))}
            >
              <Icon />
              {!phone && c === "left" && k === g.active && (
                <span className="side-active-label">{label(k)}</span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  function body(c: Column, render: (k: string) => ReactNode) {
    const list = groups(c);
    // Flex growth below one leaves space after groups are hidden or closed.
    const largest = Math.max(...list.map(g => g.weight));
    return (
      <div className="side-stack">
        {list.map((g, i) => (
          <section
            className="side-group"
            key={g.id}
            style={{ flex: g.weight / largest }}
            data-side-group={g.id}
          >
            {i > 0 && (
              <>
                <div
                  className="side-grip"
                  role="separator"
                  aria-label="Resize sidebar groups"
                  onPointerDown={(e) => {
                    const elem = e.currentTarget.parentElement!,
                      prev = elem.previousElementSibling as HTMLElement;
                    const a = prev.offsetHeight,
                      b = elem.offsetHeight,
                      top = e.clientY,
                      sum = list[i - 1].weight + g.weight;
                    const move = (m: PointerEvent) => {
                      const f = Math.max(
                        0.12,
                        Math.min(0.88, (a + m.clientY - top) / (a + b)),
                      );
                      change((l) => {
                        for (const x of l[c]) {
                          if (x.id === list[i - 1].id) x.weight = sum * f;
                          if (x.id === g.id) x.weight = sum * (1 - f);
                        }
                      });
                    };
                    const end = () => {
                      window.removeEventListener("pointermove", move);
                      window.removeEventListener("pointerup", end);
                      window.removeEventListener("pointercancel", end);
                    };
                    window.addEventListener("pointermove", move);
                    window.addEventListener("pointerup", end);
                    window.addEventListener("pointercancel", end);
                  }}
                />
                <div className="bar">{strip(c, g)}</div>
              </>
            )}
            <div
              className="side-content"
              {...drop(c, g, false)}
              data-edge={
                hint?.col === c && hint.id === g.id ? hint.edge : undefined
              }
            >
              {g.active && !isChat(g.active) && !isTool(g.active) && (
                <div
                  className="side-caption row"
                  {...middleClose(() => remove(g.active))}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(mime[0], g.active);
                    if (/\.md$/i.test(g.active))
                      e.dataTransfer.setData("application/x-slate-path", g.active);
                    e.dataTransfer.effectAllowed = "copyMove";
                  }}
                >
                  <span>{label(g.active)}</span>
                  <i />
                  <button
                    aria-label="Move to editor"
                    onClick={() => {
                      remove(g.active);
                      moveMain(g.active);
                    }}
                  >
                    <I.PanelsTopLeft />
                  </button>
                  <button
                    aria-label="Close sidebar tab"
                    onClick={() => remove(g.active)}
                  >
                    <I.X />
                  </button>
                </div>
              )}
              {g.active ? (
                render(g.active)
              ) : (
                <div className="empty">Drop tabs here</div>
              )}
            </div>
          </section>
        ))}
      </div>
    );
  }
  return {
    landing: (c: Column) =>
      dragging &&
      !phone && (
        <div
          className="side-landing"
          data-column={c}
          data-hot={hint?.col === c || undefined}
          {...drop(c, groups(c)[0], true)}
        />
      ),
    strip,
    body,
    activate,
    remove,
    restore,
    rename,
    place,
    groups,
    home,
    has: (k: string) =>
      columns.some((c) => layout[c].some((g) => g.tabs.includes(k))),
    reset: () => set({ key, data: defaults() }),
  };
}
