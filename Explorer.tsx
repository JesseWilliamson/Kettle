import { memo, useMemo, useRef, useEffect, useState } from "react";
import * as I from "lucide-react";
import { DropdownMenu as Menu, ContextMenu as C, Tooltip } from "radix-ui";
import { folder } from "./vault";
import "./explorer.css";
type Action = [string, () => void, string?];
type Args = {
  paths: string[];
  id: string;
  folders: string[];
  fold: string[];
  foldTo: (f: string[]) => void;
  open: (k: string, tab?: boolean) => void;
  actions: (s: string) => Action[];
  dialog: (n: string, p?: string) => void;
  search: (s: string) => void;
  moveFolder: (source: string, destination: string) => void;
  moveFiles: (files: string[], dir: string) => void;
  removeFiles: (files: string[]) => void;
  created: Record<string, number>;
  modified: Record<string, number>;
  pref: (k: string, v: any) => void;
  prefs: Record<string, any>;
};
function Tool({
  name,
  run,
  icon: Icon,
  on = false,
}: {
  name: string;
  run: () => void;
  icon: I.LucideIcon;
  on?: boolean;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button aria-label={name} className={on ? "active" : ""} onClick={run}>
          <Icon />
        </button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={5} className="tip">
          {name}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
const sorts = [
  "File name (A to Z)",
  "File name (Z to A)",
  "Modified time (new to old)",
  "Modified time (old to new)",
  "Created time (new to old)",
  "Created time (old to new)",
];
const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});
export function Explorer(props: Args) {
  const latest = useRef(props);
  latest.current = props;
  const handlers = useMemo(
    () => ({
      foldTo: (f: string[]) => latest.current.foldTo(f),
      open: (k: string, tab?: boolean) => latest.current.open(k, tab),
      actions: (k: string) => latest.current.actions(k),
      dialog: (n: string, p?: string) => latest.current.dialog(n, p),
      search: (s: string) => latest.current.search(s),
      moveFolder: (source: string, destination: string) =>
        latest.current.moveFolder(source, destination),
      moveFiles: (f: string[], d: string) => latest.current.moveFiles(f, d),
      removeFiles: (f: string[]) => latest.current.removeFiles(f),
      pref: (k: string, v: any) => latest.current.pref(k, v),
    }),
    [],
  );
  return (
    <ExplorerList
      {...props}
      {...handlers}
      modified={
        props.prefs.sort === 2 || props.prefs.sort === 3
          ? props.modified
          : empty
      }
    />
  );
}
const empty = {};
const ExplorerList = memo(ExplorerInner);
function ExplorerInner({
  paths,
  id,
  folders,
  fold,
  foldTo,
  open,
  actions,
  dialog,
  search,
  moveFiles,
  moveFolder,
  removeFiles,
  created,
  modified,
  pref,
  prefs,
}: Args) {
  const [selection, Select] = useState<string[]>([]),
    anchor = useRef(""),
    container = useRef<HTMLDivElement>(null);
  const [windowStart, Start] = useState(0),
    [contextKey, ContextKey] = useState("");
  const sort = Number(prefs.sort) || 0;
  const { dirs, rows } = useMemo(() => {
    const directories = new Set<string>(),
      children = new Map<string, string[]>(),
      files = new Map<string, string[]>();
    function push(m: Map<string, string[]>, k: string, v: string) {
      let a = m.get(k);
      if (!a) m.set(k, (a = []));
      a.push(v);
    }
    function register(k: string) {
      while (k && !directories.has(k)) {
        directories.add(k);
        const parent = folder(k);
        push(children, parent, k);
        k = parent.slice(0, -1);
      }
    }
    folders.forEach(register);
    for (const path of paths) {
      const p = folder(path);
      register(p.slice(0, -1));
      push(files, p, path);
    }
    const rows: { path: string; dir: boolean; depth: number }[] = [];
    const compare = (a: string, b: string) => {
      const stamps = sort >= 4 ? created : modified;
      const diff = sort >= 2 ? (stamps[b] || 0) - (stamps[a] || 0) : 0;
      return (sort % 2 ? -1 : 1) * (diff || collator.compare(a, b));
    };
    const closed = new Set(fold);
    function visit(p: string, depth: number) {
      for (const path of (children.get(p) || []).sort(collator.compare)) {
        rows.push({ path, depth, dir: true });
        if (!closed.has(path)) visit(path + "/", depth + 1);
      }
      for (const path of (files.get(p) || []).sort(compare))
        rows.push({ path, depth, dir: false });
    }
    visit("", 0);
    return { dirs: [...directories], rows };
  }, [paths, folders, fold, sort, created, modified]);
  const virtual = rows.length > 400;
  const from = virtual
      ? Math.max(0, Math.min(windowStart, rows.length - 100))
      : 0,
    to = virtual ? Math.min(rows.length, from + 130) : rows.length;
  const [rowHeight, setRowHeight] = useState(27);
  useEffect(() => {
    const first = container.current?.querySelector(".file");
    if (!first || !virtual) return;
    const observer = new ResizeObserver(() => {
      const height = first.getBoundingClientRect().height;
      if (height) setRowHeight(height + 2);
    });
    observer.observe(first);
    return () => observer.disconnect();
  }, [virtual, rows[from]?.path]);
  const hover = useRef<number | undefined>(undefined);
  function stopHover() {
    window.clearTimeout(hover.current);
    hover.current = undefined;
  }
  useEffect(() => stopHover, [fold]);

  function reveal(index: number) {
    const div = container.current;
    if (!virtual || !div || index < 0) return;
    if (
      index * rowHeight < div.scrollTop ||
      index * rowHeight > div.scrollTop + div.clientHeight - rowHeight
    ) {
      div.scrollTop = Math.max(0, index * rowHeight - div.clientHeight / 2);
      Start(Math.max(0, index - 48));
    }
  }
  useEffect(() => {
    Select([]);
    if (!id || !prefs.reveal) return;
    const f = fold.filter((x) => !id.startsWith(x + "/"));
    if (f.length !== fold.length) foldTo(f);
    reveal(rows.findIndex((r) => r.path === id));
    const timer = setTimeout(
      () =>
        container.current
          ?.querySelector(".file.selected")
          ?.scrollIntoView({ block: "nearest" }),
      40,
    );
    return () => clearTimeout(timer);
  }, [id, prefs.reveal]);
  useEffect(() => {
    if (prefs.reveal) reveal(rows.findIndex((r) => r.path === id));
  }, [rows.length]);
  const collapsed = dirs.length > 0 && dirs.every((x) => fold.includes(x));
  const toggle = (path: string) =>
    foldTo(
      fold.includes(path) ? fold.filter((x) => x !== path) : [...fold, path],
    );
  function select(e: React.MouseEvent, path: string) {
    if (e.shiftKey) {
      const a = rows.findIndex((r) => r.path === (anchor.current || id)),
        b = rows.findIndex((r) => r.path === path);
      if (a >= 0) {
        Select(
          rows
            .slice(Math.min(a, b), Math.max(a, b) + 1)
            .filter((r) => !r.dir)
            .map((r) => r.path),
        );
        return;
      }
    }
    anchor.current = path;
    if (e.altKey) {
      Select(
        selection.includes(path)
          ? selection.filter((x) => x !== path)
          : [...selection, path],
      );
      return;
    }
    Select([]);
    open(path, e.ctrlKey || e.metaKey);
  }
  const folderType = "application/x-slate-folder";
  const draggedFolder = useRef("");
  function drop(e: React.DragEvent, dir = "") {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove("dropzone");
    stopHover();
    const source = e.dataTransfer.getData(folderType);
    if (source) {
      if (
        source === draggedFolder.current &&
        dirs.includes(source) &&
        folder(source) !== dir &&
        !dir.startsWith(source + "/")
      ) {
        moveFolder(source, dir + source.split("/").at(-1)!);
        Select([]);
      }
      draggedFolder.current = "";
      return;
    }
    const data = e.dataTransfer.getData("application/x-slate-list"),
      path = e.dataTransfer.getData("application/x-slate-path");
    try {
      const group: string[] = data ? JSON.parse(data) : [path];
      if (!Array.isArray(group) || !group.every((k) => paths.includes(k)))
        return;
      const moving = group.filter((k) => folder(k) !== dir);
      if (moving.length) {
        moveFiles(moving, dir);
        Select([]);
      }
    } catch {}
  }
  function dragOver(e: React.DragEvent, directory?: string) {
    const movingFolder = e.dataTransfer.types.includes(folderType);
    if (
      movingFolder ||
      e.dataTransfer.types.includes("application/x-slate-path")
    ) {
      const source = draggedFolder.current;
      if (
        movingFolder &&
        (!source ||
          (directory + "/").startsWith(source + "/") ||
          folder(source) === (directory ? directory + "/" : ""))
      ) {
        e.stopPropagation();
        e.dataTransfer.dropEffect = "none";
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      e.currentTarget.classList.add("dropzone");
      if (
        directory &&
        fold.includes(directory) &&
        hover.current === undefined
      ) {
        hover.current = window.setTimeout(() => {
          hover.current = undefined;
          foldTo(fold.filter((p) => p !== directory));
        }, 750);
      }
    }
  }
  function keydown(e: React.KeyboardEvent<HTMLDivElement>, i: number) {
    const { path, dir } = rows[i],
      k = e.key;
    function focusRow(j: number) {
      if (!rows[j]) return;
      reveal(j);
      const item = () =>
        container.current?.querySelector<HTMLElement>(
          '[data-index="' + j + '"]',
        );
      if (item()) item()?.focus();
      else requestAnimationFrame(() => item()?.focus());
    }
    if (k === "ArrowDown" || k === "ArrowUp" || k === "Home" || k === "End") {
      const j =
        k === "Home"
          ? 0
          : k === "End"
            ? rows.length - 1
            : i + (k === "ArrowUp" ? -1 : 1);
      focusRow(j);
      if (rows[j] && e.shiftKey) {
        const files = [rows[i], rows[j]]
          .filter((r) => !r.dir)
          .map((r) => r.path);
        Select((prev) => Array.from(new Set([...prev, ...files])));
      } else if (rows[j] && !rows[j].dir && (e.ctrlKey || e.metaKey)) {
        open(rows[j].path);
      }
    } else if (k === "Escape" && selection.length) Select([]);
    else if (k === "Enter" || k === " ") {
      if (dir) toggle(path);
      else open(path, e.ctrlKey || e.metaKey);
    } else if (k === "ArrowRight") {
      if (dir && fold.includes(path)) toggle(path);
      else if (rows[i + 1]?.depth > rows[i].depth) focusRow(i + 1);
    } else if (k === "ArrowLeft") {
      if (dir && !fold.includes(path)) toggle(path);
      else {
        const parent = folder(path).slice(0, -1);
        if (parent) {
          focusRow(rows.findIndex((r) => r.path === parent));
          if (!dir) toggle(parent);
        } else if (!dir) foldTo(dirs);
      }
    } else if (k === "Delete" && !dir)
      removeFiles(selection.includes(path) ? selection : [path]);
    else if (k === "F2" && dir) dialog("Rename folder", path);
    else if (k === "F2" && !dir)
      actions(path).find((a) => a[0] === "Rename or move")?.[1]();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const activeIndex = rows.findIndex((r) => r.path === id);
  const tabStop = activeIndex >= from && activeIndex < to ? activeIndex : from;
  return (
    <>
      <div className="actions row explorer-actions">
        <Tool
          name="New note"
          icon={I.SquarePen}
          run={() => dialog("New note")}
        />
        <Tool
          name="New folder"
          icon={I.FolderPlus}
          run={() => dialog("New folder")}
        />
        <Menu.Root>
          <Menu.Trigger aria-label="Change sort order" title={sorts[sort]}>
            {sort % 2 ? <I.ArrowDownWideNarrow /> : <I.ArrowUpNarrowWide />}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content className="menu" sideOffset={5}>
              <Menu.RadioGroup
                value={String(sort)}
                onValueChange={(v) => pref("sort", +v)}
              >
                {sorts.map((s, i) => (
                  <Menu.RadioItem key={s} value={String(i)}>
                    {s}
                    <i />
                    <Menu.ItemIndicator>
                      <I.Check />
                    </Menu.ItemIndicator>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
        <Tool
          name="Auto-reveal current file"
          icon={I.GalleryVertical}
          on={prefs.reveal}
          run={() => pref("reveal", !prefs.reveal)}
        />
        <Tool
          name={collapsed ? "Expand all" : "Collapse all"}
          icon={collapsed ? I.ChevronsUpDown : I.ChevronsDownUp}
          run={() => foldTo(collapsed ? [] : dirs)}
        />
      </div>
      <div
        className="tree explorer"
        role="tree"
        aria-multiselectable="true"
        onDragEnd={() => {
          stopHover();
          draggedFolder.current = "";
          container.current?.classList.remove("dropzone");
          container.current
            ?.querySelectorAll(".dropzone")
            .forEach((e) => e.classList.remove("dropzone"));
        }}
        aria-label="Files"
        onScroll={(e) => {
          if (virtual)
            Start(
              Math.max(
                0,
                Math.floor(e.currentTarget.scrollTop / rowHeight) - 32,
              ),
            );
        }}
        ref={container}
        onDragOver={dragOver}
        onDragLeave={(e) => e.currentTarget.classList.remove("dropzone")}
        onDrop={(e) => drop(e)}
        onClick={(e) => {
          if (e.target === e.currentTarget) Select([]);
        }}
      >
        {virtual && <div style={{ height: from * rowHeight }} />}
        {rows.slice(from, to).map(({ dir, path, depth }, idx) => {
          const i = from + idx;
          const name = path.split("/").at(-1)!;
          const dot = dir ? -1 : name.lastIndexOf(".");
          const ext = dot > 0 ? name.slice(dot + 1) : "";

          const closed = fold.includes(path),
            chosen = selection.includes(path),
            active = path === id;
          const options: Action[] =
            contextKey !== path
              ? []
              : dir
                ? [
                    ["New note", () => dialog("New note", path + "/")],
                    ["New folder", () => dialog("New folder", path + "/")],
                    ["New canvas", () => dialog("New canvas", path + "/")],
                    ["New base", () => dialog("New base", path + "/")],
                    ["Rename folder", () => dialog("Rename folder", path)],
                    ["Search in folder", () => search('path:"' + path + '/" ')],
                    ["Copy path", () => navigator.clipboard.writeText(path)],
                  ]
                : chosen && selection.length > 1
                  ? [
                      [
                        `Open ${selection.length} files`,
                        () => {
                          selection.forEach((k) => open(k, true));
                          Select([]);
                        },
                      ],
                      [
                        `Delete ${selection.length} files`,
                        () => {
                          removeFiles(selection);
                          Select([]);
                        },
                      ],
                    ]
                  : actions(path);
          return (
            <C.Root
              key={path}
              onOpenChange={(b) => {
                ContextKey(b ? path : "");
              }}
            >
              <C.Trigger asChild>
                <div
                  role="treeitem"
                  data-index={i}
                  onContextMenuCapture={() => ContextKey(path)}
                  aria-level={depth + 1}
                  aria-selected={active || chosen}
                  aria-expanded={dir ? !closed : undefined}
                  tabIndex={i === tabStop ? 0 : -1}
                  title={path}
                  className={
                    "file " +
                    (dir ? "folder " : "") +
                    (active ? "selected " : "") +
                    (chosen ? "chosen" : "")
                  }
                  style={{ marginInlineStart: depth * 17 }}
                  onKeyDown={(e) => keydown(e, i)}
                  onClick={(e) => (dir ? toggle(path) : select(e, path))}
                  onAuxClick={(e) => !dir && e.button === 1 && open(path, true)}
                  draggable
                  onDragStart={(e) => {
                    if (dir) {
                      draggedFolder.current = path;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData(folderType, path);
                      return;
                    }
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("application/x-slate-path", path);
                    const list = chosen ? selection : [path];
                    e.dataTransfer.setData(
                      "application/x-slate-list",
                      JSON.stringify(list),
                    );
                    e.dataTransfer.setData(
                      "text/plain",
                      list
                        .map((x) => "[[" + x.replace(/\.md$/i, "") + "]]")
                        .join("\n"),
                    );
                  }}
                  onDragOver={dir ? (e) => dragOver(e, path) : undefined}
                  onDragLeave={(e) => {
                    e.currentTarget.classList.remove("dropzone");
                    stopHover();
                  }}
                  onDrop={dir ? (e) => drop(e, path + "/") : undefined}
                >
                  {depth > 0 && (
                    <i
                      className="explorer-guides"
                      style={{ width: depth * 17 }}
                      aria-hidden
                    />
                  )}
                  {dir ? (
                    <>
                      <I.ChevronRight aria-hidden />
                      {closed ? (
                        <I.Folder className="entry-icon" aria-hidden />
                      ) : (
                        <I.FolderOpen className="entry-icon" aria-hidden />
                      )}
                    </>
                  ) : ext?.toLowerCase() === "canvas" ? (
                    <I.LayoutDashboard className="entry-icon" aria-hidden />
                  ) : ext?.toLowerCase() === "base" ? (
                    <I.Table2 className="entry-icon" aria-hidden />
                  ) : (
                    <I.FileText className="entry-icon" aria-hidden />
                  )}
                  <span>{ext ? name.slice(0, dot) : name}</span>
                  {ext && ext.toLowerCase() !== "md" && (
                    <b className="nav-file-tag">{ext}</b>
                  )}
                </div>
              </C.Trigger>
              <C.Portal>
                <C.Content className="menu">
                  {options.map(([n, f]) => (
                    <C.Item key={n} onSelect={() => setTimeout(f, 0)}>
                      {n}
                    </C.Item>
                  ))}
                </C.Content>
              </C.Portal>
            </C.Root>
          );
        })}
        {virtual && <div style={{ height: rowHeight * (rows.length - to) }} />}
        {!rows.length && (
          <button onClick={() => dialog("New note")}>
            <I.Plus />
            Create a note
          </button>
        )}
      </div>
    </>
  );
}
