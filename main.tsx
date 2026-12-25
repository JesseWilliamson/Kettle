import {MemoryRoom,type Seed} from "./MemoryRoom";
import {encode,pathFor,type Memory} from "./memory.mjs";
import { StudyRoom, moveStudy } from "./StudyRoom";
import {exportVault} from "./iosExport";
import "./ui/system.css";
import { accountId, cloudAccount } from "./account";
import { OfflineAccess } from "./OfflineAccess";
import { AgentAccess } from "./AgentAccess";
import { UsageMeters } from "./UsageMeters";
import { cloudAi } from "./ui/cloudAi";
import { AccountPanel, watchSession } from "./AccountPanel";
import { preferences as scopedStorage } from "./account";
import { middleClose } from "./tabMouse";
import { Select } from "./Select";
import { useEffect, useState, useRef, useMemo, useDeferredValue } from "react";
import { createRoot } from "react-dom/client";
import {
  Dialog,
  DropdownMenu as Menu,
  ContextMenu as Context,
  Tooltip,
  Switch,
} from "radix-ui";
import * as I from "lucide-react";
import { EditorView } from "@codemirror/view";
import { zipSync, strToU8 } from "fflate";
import { Editor, preview, editorPrefix } from "./Editor";
import Graph from "./Graph";
import { type ImportPlan, checkCapacity } from "./importNotes";
import { ImportNotes } from "./ImportNotes";
import "./notes-access.css";
import { Board, Base } from "./Views";
import {
  folder,
  title,
  resolve,
  links,
  props,
  Vault,
  persist,
  load,
  desktop,
} from "./vault";
import "@fontsource-variable/inter/index.css";
import "katex/dist/katex.min.css";
import "./style.css";
import { useThemes, type ThemeSource } from "./Themes";
import { Attachment, useRecording } from "./Media";
import { Prompt, type PromptItem } from "./Prompt";
import { renderTemplate, dateString } from "./Notes";
import Properties from "./Properties";
import { useCore } from "./Core";
import { useHotkeys } from "./Hotkeys";
import { onExternalChange } from "./vault";
import { Recovery } from "./Recovery";
import { saveVersion, journalMove, finishMove, pendingMove } from "./journal";
import { saveAttachment } from "./vault";
import { Explorer } from "./Explorer";
import { runSearch } from "./search";
import {
  checkFolder,
  removeEmpty,
  preflight,
  createDir,
  renameMany,
  readVault,
} from "./vault";

import { getAttachment, loadDevice, loadAccount, inspectVault } from "./vault";
import { collectMedia, unpack } from "./sync/media";
import { type SyncProps, useSync } from "./sync/useSync";
import { useAccountSync } from "./sync/useAccountSync";
import { validPath } from "./sync/engine";
import Dock, { type DockHandle } from "./Dock";
import { useSidebars, isTool } from "./Sidebars";
import "./workspace.css";
import { Phone, usePhone } from "./Phone";
import { Settings, CommandPins, AccentPicker } from "./Settings";
const hosted = !!document.querySelector('meta[name="slate-site"]');
const isBlank = (k: string) => typeof k === "string" && k.startsWith(":new:");
const virtual = (k: string) => typeof k === "string" && k.startsWith(":");
const tabLabel = (k: string) =>
  isBlank(k)
    ? "New tab"
    : k === ":graph"
        ? "Graph view"
        : virtual(k)
          ? k.slice(1)
          : title(k);
const canRestore = (k: string) =>
  isBlank(k) || isChat(k) || k === ":graph" || isTool(k);
type Action = [string, () => void, string?];
const localKey = "personal";
const noteStore = "slate:personal:notes";
const read = (key: string, f: any) => {
  try {
    const value = JSON.parse(scopedStorage.getItem("slate:" + key)!);
    if (value == null) return f;
    const strings = (xs: any) =>
      Array.isArray(xs) ? xs.filter((x) => typeof x === "string") : [];
    if (key.startsWith("session:")) {
      const data: Record<string, any> = {};
      for (const field of [
        "tabs",
        "stars",
        "fold",
        "folders",
        "pinned",
        "recent",
        "queries",
      ])
        if (Array.isArray(value[field])) data[field] = strings(value[field]);
      if (typeof value.id === "string") data.id = value.id;
      for (const field of ["created", "modified"])
        if (value[field] && typeof value[field] === "object")
          data[field] = value[field];
      if (Array.isArray(value.marks))
        data.marks = value.marks.filter(
          (m: any) =>
            typeof m?.query === "string" && typeof m.match === "boolean",
        );
      return data;
    }
    if (key === "bookmarks") return strings(value);
    if (key === "id") return typeof value === "string" ? value : f;
    if (!value || typeof value !== "object" || Array.isArray(value)) return f;
    if (key === "preferences") {
      const safe: any = { ...f };
      safe.pinnedCommands = [...new Set(strings(value.pinnedCommands))];
      for (const k of Object.keys(value))
        if (
          typeof value[k] === typeof safe[k] ||
          typeof value[k] === "boolean" ||
          typeof value[k] === "string" ||
          typeof value[k] === "number"
        )
          safe[k] = value[k];
      safe.font = Math.min(30, Math.max(11, Number(safe.font) || 16));
      if (
        (!value.filamentPalette && safe.accent === "#65aff2") ||
        (!safe.pagesPalette && safe.accent === "#86dfc0") ||
        !/^#[a-f0-9]{6}$/i.test(safe.accent)
      )
        safe.accent = "#339cff";
      safe.pagesPalette = true;
      safe.filamentPalette = true;
      return safe;
    }
    if (key.startsWith("layouts"))
      return Object.fromEntries(
        Object.entries(value).filter(
          ([, l]: [string, any]) =>
            Array.isArray(l?.tabs) &&
            typeof l.id === "string" &&
            typeof l.side === "string" &&
            typeof l.info === "string",
        ),
      );
    return value;
  } catch {
    return f;
  }
};
function put(key: string, value: any) {
  scopedStorage.setItem("slate:" + key, JSON.stringify(value));
}
function initialNotes(store = noteStore) {
  let raw: string | null = null;
  try {
    raw = scopedStorage.getItem(store);
    if (raw === null) return { raw, notes: {} as Vault, invalid: false };
    const data = JSON.parse(raw);
    if (
      !data ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      !Object.entries(data).every(
        ([k, t]) =>
          typeof t === "string" &&
          /\.(md|canvas|base)$/i.test(k) &&
          k
            .split("/")
            .every((p) => p !== "." && p !== ".." && !p.includes("\\")),
      )
    )
      throw Error();
    return { raw, notes: data as Vault, invalid: false };
  } catch {
    return { raw, notes: {} as Vault, invalid: true };
  }
}
const loaded = initialNotes();
// Keep edits made in the old bundled notebooks available for local export.
// Never open them by default or upload them as account files.
const earlier = ["slate:notes", "slate:harbour:notes"].filter((store) => {
  try {
    const raw = scopedStorage.getItem(store);
    return !!raw && raw !== "{}";
  } catch {
    return false;
  }
});
const initialVault: Vault = loaded.notes;
const session = read("session:" + localKey, {});
const initial = session.id || "";
const today = () => new Date().toLocaleDateString("sv-SE");
import { Button } from "./ui/button";
import { NoteInfo, SlateMark } from "./ui/Workspace";
import "./ui/studio.css";
import { MiniGraph } from "./ui/MiniGraph";
import { neighbourhood } from "./ui/connections";
import { Chat } from "./ui/Chat";
import { useBots } from "./ui/bots";
import { useChatBook, isChat, newChatId } from "./ui/chatBook";
import "./ui/pages.css";
import { BlobContext, BlobSettings, readLook } from "./ui/Bot";
import { createPortal } from "react-dom";
function Btn({
  name,
  icon: Icon,
  on,
  active = false,
  disabled = false,
  panel,
}: {
  name: string;
  icon: I.LucideIcon;
  on: (event: React.MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  disabled?: boolean;
  panel?: string;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          draggable={!!panel}
          onDragStart={
            panel
              ? (e) =>
                  e.dataTransfer.setData("application/x-slate-panel", panel)
              : undefined
          }
          aria-label={name}
          className={active ? "active" : ""}
          onClick={on}
        >
          <Icon />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content sideOffset={6} className="tip">
          {name}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
function Drop({
  children,
  items,
  name,
}: {
  children: React.ReactNode;
  items: Action[];
  name: string;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger aria-label={name}>{children}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="menu"
          sideOffset={5}
          align={name === "Switch vault" ? "start" : "end"}
          onCloseAutoFocus={(event) => {
            // A fast vault change can focus the next editor before the closing
            // menu unmounts. Leave focus there so navigation keys reach it.
            if (
              document.activeElement?.closest(
                ".cm-content, .inline-title, [role=dialog]",
              )
            )
              event.preventDefault();
          }}
        >
          {items.map(([n, f, k]) => (
            <Menu.Item key={n} onSelect={() => setTimeout(f, 0)}>
              {n}
              <i />
              {k}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
function App() {
  const phone = usePhone();
  const autoDevice = hosted;
  const [opening, Opening] = useState(autoDevice);
  const promptInstall = useRef<any>(null);
  useEffect(() => {
    if (hosted) {
      if (!accountId)
        navigator.serviceWorker?.register("/sw.js").catch(() => {});
      const install = (e: Event) => {
        e.preventDefault();
        promptInstall.current = e;
      };
      window.addEventListener("beforeinstallprompt", install);
      if (autoDevice) void openVault(false, cloudAccount ? "account" : true).finally(() => Opening(false));
      return () => window.removeEventListener("beforeinstallprompt", install);
    }
  }, []);
  const dragPanel = (e: React.DragEvent, k: string) => {
    e.dataTransfer.setData("application/x-slate-panel", k);
    e.dataTransfer.effectAllowed = "move";
  };

  const savedRaw = useRef(loaded.raw),
    savedVault = useRef<Vault | null>(loaded.raw === null ? null : initialVault);
  const [v, V] = useState<Vault>(initialVault),
    [id, ID] = useState<string>(
      Object.hasOwn(initialVault, initial) ||
        (typeof initial === "string" && canRestore(initial))
        ? initial
        : Object.keys(initialVault)[0] || "",
    ),
    [disk, Disk] = useState(""),
    [error, Err] = useState(""),
    [busy, Busy] = useState(0);
  const [storage, Storage] = useState<"folder" | "account" | "device">("device");
  const personal = storage === "account";
  const [external, External] = useState("");
  useEffect(() => onExternalChange(External), []);
  const [generation, Generation] = useState(0),
    [attachments, Assets] = useState<string[]>([]),
    fileInput = useRef<HTMLInputElement>(null);
  const [vaultKey, VaultKey] = useState<string>(localKey),
    [source, Source] = useState<ThemeSource>({ themes: [], snippets: [] });
  const [tabs, Tabs] = useState<string[]>(() =>
      [...new Set<string>([...(session.tabs || []), id])].filter(
        (k) => k in initialVault || canRestore(k),
      ),
    ),
    [past, Past] = useState<string[]>([]),
    [future, Future] = useState<string[]>([]);
  const [locked, Lock] = useState(false),
    blocking = useRef(false);
  const [conflicts, Conflicts] = useState<Record<string, string>>({}),
    [pinned, Pin] = useState<string[]>(session.pinned || []),
    [closed, Closed] = useState<string[]>([]);
  const [marks, Marks] = useState<{ query: string; match: boolean }[]>(
      session.marks || [],
    ),
    [match, Match] = useState(false);
  const [recent, Recent] = useState<string[]>(session.recent || []),
    [queries, Queries] = useState<string[]>(session.queries || []);
  const [created, Created] = useState<Record<string, number>>(
      session.created || {},
    ),
    [modified, Modified] = useState<Record<string, number>>(
      session.modified || {},
    );
  const changed = Object.keys(conflicts);
  const [rightWidth, RightWidth] = useState(342);
  const [horizontal, Horizontal] = useState(false);
  const [closedMode, ClosedMode] = useState("Live");
  const [scrollLine, ScrollLine] = useState<{
    key: string;
    line: number;
  } | null>(null);
  const focusSearch = useRef<HTMLInputElement>(null);
  const togglePin = (k: string) =>
    Pin((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const [pdfPage, Page] = useState<{ path: string; page: number } | null>(null);
  const [target, Target] = useState(""),
    [second, Second] = useState(""),
    [secondMode, SecondMode] = useState("Read"),
    [workspace, Workspace] = useState<Record<string, any>>(read("layouts", {}));
  const secondEditor = useRef<EditorView | null>(null);
  const bots = useBots(vaultKey);
  const [memory,showMemory]=useState<Seed|null>(null)
  async function saveMemories(batch:Memory[]){
    if(locked||blocking.current||importing||recording.active||changed.length||busy||pending)
      throw Error("Finish pending changes before saving memories.")
    let done=0
    await exclusive(async()=>{
      for(const m of batch){
        const key=pathFor(m),text=encode(m)
        if(Object.hasOwn(v,key)||!await write(key,text))break
        V(old=>({...old,[key]:text}))
        Created(old=>({...old,[key]:Date.now()}))
        Modified(old=>({...old,[key]:Date.now()}))
        done++
      }
    })
    if(done!==batch.length)throw Error(done+" of "+batch.length+" saved. Check your vault before retrying.")
  }
  const [studying,study]=useState<string | null>(null);
  const book = useChatBook(vaultKey, generation);
  function showChat(k: string, from?: string, main = false) {
    if (!core.enabled("AI chat")) return;
    if (phone) {
      rails.remove(k);
      dock.current?.remove(k);
      navigate(k, true, true, true);
      return;
    }
    if (tabs.includes(k)) {
      navigate(k);
      return;
    }
    if (dock.current?.focus(k)) {
      Full(false);
      return;
    }
    if (rails.activate(k)) return;
    if (from && !main) {
      for (const side of ["left", "right"] as const) {
        const group = rails.groups(side).find((g) => g.tabs.includes(from));
        if (group) {
          rails.place(
            k,
            side,
            group.id,
            "center",
            group.tabs[group.tabs.indexOf(from) + 1],
          );
          return;
        }
      }
    }
    if (main || from) navigate(k, true, true, true);
    else rails.place(k, "right");
  }
  function openChat() {
    if(phone && isChat(id) && activePath){navigate(activePath);return}
    const current = rails.groups("right").find((g) => isChat(g.active))?.active;
    showChat(isChat(id) ? id : current || ":AI chat");
  }
  async function forgetChat(k: string) {
    if (!(await book.remove(k))) return;
    if (k !== ":AI chat") {
      if (tabs.includes(k)) close(k);
      if (rails.has(k)) rails.remove(k);
      dock.current?.remove(k);
      Closed((xs) => xs.filter((x) => x !== k));
      Past((xs) => xs.filter((x) => x !== k));
      Future((xs) => xs.filter((x) => x !== k));
      book.hosts.delete(k);
    }
  }
  const [left, Left] = useState(!phone),
    [right, Right] = useState(false),
    [graph, G] = useState(
      !phone &&
        !!id &&
        !canRestore(id) &&
        !tabs.includes(":graph") &&
        !JSON.stringify(read("sidebars:" + localKey, {})).includes(
          '":graph"',
        ) &&
        !("axis" in read("dock:" + localKey, {})) &&
        (!!desktop || innerWidth >= 1080),
    ),
    [side, Side] = useState("Files"),
    [info, Info] = useState("Backlinks"),
    [mode, Mode] = useState<string>(
      read("preferences", {}).defaultMode || "Live",
    );
  const [width, W] = useState(258),
    [split, Split] = useState(36),
    [full, Full] = useState(false),
    [fold, Fold] = useState<string[]>(session.fold || []),
    [folders, Folders] = useState<string[]>(session.folders || []);
  const [search, Search] = useState(""),
    [modal, M] = useState(""),
    [q, Q] = useState(""),
    [stars, Stars] = useState<string[]>(session.stars || []),
    [pending, Pending] = useState(false);
  const [prefs, Prefs] = useState(
      read("preferences", {
        keybindings: "standard",
        propertiesMode: "visible",
        pairs: true,
        lineNumbers: false,
        light: false,
        font: 16,
        accent: "#339cff",
        pagesPalette: true,
        filamentPalette: true,
        limit: true,
        inline: true,
        recovery: true,
      }),
    ),
    [slide, Slide] = useState(0);
  const editor = useRef<EditorView | null>(null),
    scroll = useRef<HTMLDivElement>(null),
    positions = useRef(new Map<string, number>()),
    area = useRef<HTMLDivElement>(null);
  const pathsSignature = JSON.stringify(Object.keys(v));
  const keys = useMemo<string[]>(
      () =>
        JSON.parse(pathsSignature).sort((a: string, b: string) =>
          a.localeCompare(b),
        ),
      [pathsSignature],
    ),
    s = v[id] || "",
    md = /\.md$/i.test(id),
    name = personal ? "My notes" : cloudAccount && storage === "device" ? "On this device" : disk || "My notes";
  const editingPrefs = {
    keybindings: prefs.keybindings,
    lineNumbers: prefs.lineNumbers,
    pairs: prefs.pairs,
    propertiesMode: prefs.propertiesMode,
  };
  const pref = (k: string, val: any) => {
    const p = { ...prefs, [k]: val };
    Prefs(p);
    put("preferences", p);
  };
  useEffect(() => {
    if (id && !virtual(id))
      Recent((r) => [id, ...r.filter((k) => k !== id)].slice(0, 40));
  }, [id, vaultKey]);
  useEffect(() => {
    try {
      put("session:" + vaultKey, {
        id,
        tabs,
        fold,
        marks,
        stars,
        pinned,
        recent,
        queries,
        ...(!disk ? { folders, created, modified } : {}),
      });
    } catch {
      Err("Could not save workspace preferences. Storage may be full.");
    }
  }, [
    id,
    vaultKey,
    tabs,
    fold,
    marks,
    stars,
    pinned,
    recent,
    queries,
    folders,
    created,
    modified,
    disk,
  ]);
  const files = useMemo(() => [...keys, ...attachments], [keys, attachments]);
  const latest = useRef({ v, id, edit });
  latest.current = { v, id, edit };
  function attach(asset: string, note: string) {
    Assets((a) => [...new Set([...a, asset])]);
    const state = latest.current;
    if (!(note in state.v)) return;
    const text = "![[" + asset + "]]";
    const view = editor.current;
    if (state.id === note && view) {
      const pos = view.state.selection.main.head;
      view.dispatch({
        changes: { from: pos, insert: text },
        selection: { anchor: pos + text.length },
      });
      view.focus();
    } else state.edit(note, state.v[note] + "\n" + text + "\n");
  }
  const recording = useRecording(!!disk, id, attach, Err);
  const [importing, Importing] = useState(false);
  async function upload(file: File, note: string) {
    if (!disk || !note.toLowerCase().endsWith(".md") || importing)
      return Err(
        "Open a Markdown note in a folder vault to import an attachment.",
      );
    Importing(true);
    try {
      const path = "Attachments/" + file.name;
      if (personal) {
        if (!validPath(path)) throw Error("Rename this attachment before uploading.");
        await checkCapacity(v, attachments, new Map([[path, file]]));
      }
      await saveAttachment(path, file);
      attach(path, note);
    } catch (e: any) {
      Err(e.message);
    } finally {
      Importing(false);
    }
  }
  const [dropped, Dropped] = useState<File[]>([]);
  function importDropped(files: File[]) {
    Dropped(files);
    dialog("Import files");
  }
  useEffect(() => {
    if (modal !== "Import files" && dropped.length) Dropped([]);
  }, [modal, dropped]);
  async function importPlan(plan: ImportPlan) {
    const paths = Object.keys(plan.notes);
    if (plan.media.size && !disk) throw Error("Open a device or folder vault to import attachments.");
    if (external || pending || busy || importing || changed.length || blocking.current || recording.active)
      throw Error("Finish pending changes and reload external edits before importing.");
    let failure: unknown;
    await exclusive(async () => {
      try {
        const additions = [...paths, ...plan.media.keys()];
        const occupied = new Set([...files,...folders].map(k=>k.normalize("NFC").toLowerCase()));
        if (additions.some(k=>occupied.has(k.normalize("NFC").toLowerCase())))
          throw Error("The workspace changed. Select the files again.");
        const next = {...v, ...plan.notes};
        if (disk) {
          await inspectVault();
          if (personal) await checkCapacity(next, attachments, plan.media);
          await preflight(paths);
          if (paths.length) {
            await journalMove(vaultKey, v, next);
            Pending(true);
          }
          const added: string[] = [];
          const written: Vault = {};
          try {
            for (const [path, blob] of plan.media) {
              await saveAttachment(path, blob);
              added.push(path);
            }
            for (const path of paths) {
              if (!(await write(path, plan.notes[path])))
                throw Error("Import interrupted. Check file recovery before retrying.");
              written[path] = plan.notes[path];
            }
          } finally {
            if (added.length) Assets(a => [...a, ...added]);
            if (paths.length) V({...v, ...written});
          }
          if (paths.length) {
            await finishMove(vaultKey);
            Pending(false);
          }
        } else {
          if (loaded.invalid || scopedStorage.getItem(noteStore) !== savedRaw.current)
            throw Error("Browser storage changed. Reload before importing.");
          const raw=JSON.stringify(next);
          scopedStorage.setItem(noteStore,raw);
          savedRaw.current=raw;
          savedVault.current=next;
        }
        V(next);
        const now = Date.now();
        const dates=Object.fromEntries(paths.map(k=>[k,now]));
        Created(old=>({...old,...dates}));
        Modified(old=>({...old,...dates}));
        const dirs = additions.flatMap(k=>k.split("/").slice(0,-1).map((_,i)=>k.split("/").slice(0,i+1).join("/")));
        Folders(old=>[...new Set([...old,...dirs])]);
        Fold(old=>old.filter(k=>!dirs.includes(k)));
        G(false);
        navigate(additions[0],true);
      } catch(e) { failure=e; }
    });
    if (failure) throw failure;
  }
  const snapTimes = useRef(new Map<string, number>());
  useEffect(() => {
    let live = true;
    snapTimes.current.clear();
    pendingMove(vaultKey)
      .then((m) => {
        if (live) Pending(!!m);
      })
      .catch(() => {
        if (live && disk) Err("Recovery storage is unavailable.");
      });
    return () => {
      live = false;
    };
  }, [vaultKey, generation]);
  function snapshot(k: string, text: string, kind: "conflict" | "edit") {
    if (kind === "edit" && prefs.recovery === false) return;
    void saveVersion(vaultKey, k, text, kind).catch(() =>
      Err(
        "Unable to save recovery snapshot. Export your edits before leaving.",
      ),
    );
  }
  const core = useCore(vaultKey, !!desktop, (label, on) => {
    if (!on && label === "AI chat") book.hosts.clear();
    if (!on && label === "Graph view") {
      G(false);
      Full(false);
    }
    if (label === side && !on) Side("Files");
    if (info === label && !on) Info("Backlinks");
  });
  useEffect(() => {
    if (!core.enabled("Graph view")) {
      if (tabs.includes(":graph")) close(":graph");
      G(false);
      Full(false);
    }
    if (!core.enabled("AI chat")) book.hosts.clear();
  }, [core.hidden]);
  const dock = useRef<DockHandle | null>(null);
  useEffect(() => {
    for (const k of book.hosts.keys()) {
      if (
        !tabs.includes(k) &&
        !rails.has(k) &&
        !dock.current?.has(k) &&
        !book.hosts.get(k)?.isConnected
      )
        book.hosts.delete(k);
    }
  });
  const [focusPath, FocusPath] = useState("");
  const [fixedRoot, FixedRoot] = useState("");
  const activePath = files.includes(focusPath)
    ? focusPath
    : files.includes(id)
      ? id
      : recent.find((k) => files.includes(k)) || "";
  const [previewRoot, showPreview] = useState("");
  const traceTimer = useRef(0);
  useEffect(() => {
    showPreview("");
    return () => {
      clearTimeout(traceTimer.current);
    };
  }, [vaultKey, generation]);
  function traceLinks(root: string, paths: string[][], preview = true, color = readLook(prefs.blob).color) {
    if (!core.enabled("Graph view")) return;
    if (preview && root === id && md) showPreview(root);
    if (preview && isChat(id) && phone) {
      navigate(root);
      showPreview(root);
    }
    clearTimeout(traceTimer.current);
    traceTimer.current = window.setTimeout(
      () =>
        window.dispatchEvent(
          new CustomEvent("slate:trace", {
            detail: { root, paths, color },
          }),
        ),
      150,
    );
  }
  function linkNotes(root: string, end: string, color: string) {
    if (
      !Object.hasOwn(v, root) ||
      !Object.hasOwn(v, end) ||
      blocking.current ||
      root in conflicts ||
      /[\[\]#|\n]/.test(end)
    )
      return false;
    if (!links(v[root]).some((raw) => resolve(v, raw, root) === end)) {
      const path = "/" + end.replace(/\.md$/i, "");
      if (resolve(v, path, root) !== end) return false;
      const nl = v[root].includes("\r\n") ? "\r\n" : "\n";
      edit(root, v[root] + nl + nl + "[[" + path + "]]" + nl);
    }
    traceLinks(root, [[root, end]], true, color);
    return true;
  }
  const nameFor = (k: string) => isChat(k) ? book.title(k) : tabLabel(k);
  function detach(k: string, source = "") {
    if (source.endsWith("-dock")) {
      dock.current?.remove(k);
      return;
    }
    if (source.endsWith("-side")) {
      rails.remove(k);
      return;
    }
    if (source.endsWith("-panel")) {
      if (k === ":graph") {
        G(false);
        Full(false);
      }
      if (k === second) Second("");
      return;
    }
    if (source.endsWith("-tab") && tabs.includes(k)) {
      Tabs((t) => t.filter((x) => x !== k));
      if (k === id)
        ID(tabs[tabs.indexOf(k) + 1] || tabs[tabs.indexOf(k) - 1] || "");
    }
  }
  function intoMain(k: string, source = "", before?: string) {
    if (source === "return" && isTool(k)) {
      rails.restore(k);
      return;
    }
    detach(k, source);
    if (k === ":graph") {
      G(false);
      Full(false);
    }
    navigate(k, true, true, true);
    Tabs((t) => {
      if (!before || !t.includes(before) || before === k) return t;
      const next = t.filter((x) => x !== k);
      next.splice(next.indexOf(before), 0, k);
      return next;
    });
  }
  const rails = useSidebars({
    scope: vaultKey,
    phone,
    valid: (k) =>
      isChat(k) ? core.enabled("AI chat") : files.includes(k) || canRestore(k),
    enabled: core.enabled,
    label: nameFor,
    open: (c, k) => {
      if (isTool(k)) {
        if ([":Files", ":Search", ":Bookmarks"].includes(k)) Side(k.slice(1));
        else Info(k.slice(1));
      }
      if (c === "left") {
        Left(true);
        if (phone) Right(false);
      } else {
        Right(true);
        if (phone) Left(false);
      }
    },
    from: detach,
    moveMain: (k) => intoMain(k),
  });
  function revealTool(k: string) {
    if (rails.activate(k)) return;
    if (tabs.includes(k)) {
      navigate(k);
      return;
    }
    if (!phone && dock.current?.focus(k)) return;
    rails.restore(k);
  }
  useEffect(() => {
    FocusPath("");
    FixedRoot("");
  }, [generation]);
  useEffect(() => {
    if (id in v) FocusPath(id);
  }, [id]);
  const themes = useThemes(vaultKey, source, prefs, pref);
  function flushLocal() {
    if (loaded.invalid) {
      Conflicts({
        Storage:
          "My notes" +
          " data could not be read. Original storage preserved. Export your edits before leaving.",
      });
      return false;
    }
    if (savedVault.current === v) return true;
    try {
      if (scopedStorage.getItem(noteStore) !== savedRaw.current) {
        Conflicts({
          Storage:
            "My notes" +
            " changed in another window. Export your changes before reloading.",
        });
        return false;
      }
      const raw = JSON.stringify(v);
      scopedStorage.setItem(noteStore, raw);
      savedRaw.current = raw;
      savedVault.current = v;
      return true;
    } catch {
      Conflicts({
        Storage: "Browser storage full. Export a ZIP before closing.",
      });
      return false;
    }
  }
  useEffect(() => {
    if (disk) return;
    if (keys.length < 500) {
      flushLocal();
      return;
    }
    const timer = setTimeout(flushLocal, 300);
    window.addEventListener("pagehide", flushLocal);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", flushLocal);
    };
  }, [v, disk]);
  useEffect(() => {
    document
      .querySelector(".tabs .current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const position = positions.current.get(id) || 0;
    scroll.current?.scrollTo(0, position);
    const frame = requestAnimationFrame(() =>
      scroll.current?.scrollTo(0, position),
    );
    return () => cancelAnimationFrame(frame);
  }, [id, generation]);
  useEffect(() => {
    const el = document.querySelector(".tabs");
    if (!el) return;
    const observer = new ResizeObserver(() =>
      el
        .querySelector(".current")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [full, generation]);
  const paneRefs = useMemo(
    () => new Map<string, { current: EditorView | null }>(),
    [generation],
  );
  function refFor(k: string) {
    if (!paneRefs.has(k)) paneRefs.set(k, { current: null });
    return paneRefs.get(k)!;
  }
  useEffect(() => {
    window.onbeforeunload =
      busy || locked || changed.length || recording.active || importing
        ? (e) => {
            e.preventDefault();
            e.returnValue = true;
          }
        : null;
  }, [busy, locked, changed.length, recording.active, importing]);
  useEffect(() => {
    Left(!phone);
    Right(false);
    if (phone) {
      Second("");
      G(false);
      Full(false);
    }
  }, [phone]);
  const targetPane = useRef<((k: string) => void) | null>(null);
  function dialog(n: string, val = "") {
    targetPane.current = null;
    if (phone) {
      Left(false);
      Right(false);
    }
    Q(val);
    M(n);
  }
  function layout(n: string) {
    const l = workspace[n];
    if (!l) return;
    Left(l.left);
    Right(l.right);
    Side(l.side);
    Info(l.info);
    W(l.width);
    Split(l.split);
    G(l.graph && core.enabled("Graph view"));
    Horizontal(!!l.horizontal);
    SecondMode(l.secondMode || "Read");
    RightWidth(l.rightWidth || 265);
    Pin((l.pinned || []).filter((k: string) => files.includes(k)));
    Mode(l.mode);
    Full(false);
    Second(Object.hasOwn(v, l.second) ? l.second : "");
    const saved = l.tabs.filter((k: string) => files.includes(k));
    if (saved.length) {
      Tabs(saved);
      ID(saved.includes(l.id) ? l.id : saved[0]);
    }
  }
  function newTab() {
    navigate(":new:" + crypto.randomUUID(), true);
  }
  function mainGraph() {
    if (!core.enabled("Graph view")) return;
    if (!phone && dock.current?.focus(":graph")) return;
    if (rails.activate(":graph")) return;
    G(false);
    Full(false);
    navigate(":graph", true);
  }
  function navigate(k: string, tab = false, record = true, forceTab = false) {
    if (phone) {
      Left(false);
      Right(false);
      G(false);
    }
    if (k === ":graph") G(false);
    if (record && k !== id) {
      Past((p) => [...p, id].filter(Boolean));
      Future([]);
    }
    Tabs((t) =>
      t.includes(k)
        ? t
        : (tab && (!isBlank(id) || forceTab)) ||
            isBlank(k) ||
            (virtual(id) && !isBlank(id)) ||
            pinned.includes(id) ||
            !t.includes(id)
          ? [...t, k]
          : t.map((x) => (x === id ? k : x)),
    );
    ID(k);
    if (files.includes(k)) FocusPath(k);
    Full(false);
    M("");
    if (innerWidth < 760) Left(false);
  }
  async function write(k: string, txt: string | null, styleSource?: string) {
    if (!disk) return true;
    Busy((b) => b + 1);
    let success = true;
    function fail(msg: string) {
      if (txt !== null) snapshot(k, txt, "conflict");
      success = false;
      Conflicts((old) => ({ ...old, [k]: msg }));
    }
    try {
      await persist(k, txt, fail, styleSource);
    } catch (e: any) {
      fail(k + " — " + e.message);
    } finally {
      Busy((b) => b - 1);
    }
    return success;
  }
  async function exclusive(action: () => Promise<void>, force = false) {
    if (blocking.current) return;
    if (recording.active || importing) {
      Err("Finish the recording or attachment import first.");
      return;
    }
    if (busy || (!force && changed.length)) {
      Err(
        busy
          ? "Wait for pending saves to finish."
          : "Resolve the unsaved changes first.",
      );
      return;
    }
    blocking.current = true;
    Lock(true);
    try {
      await action();
    } catch (e: any) {
      if (e.name !== "AbortError") Err(e.message || String(e));
    } finally {
      blocking.current = false;
      Lock(false);
    }
  }
  function edit(k: string, txt: string) {
    if (blocking.current || v[k] === txt) return;
    Modified((m) => ({ ...m, [k]: Date.now() }));
    if (!Object.hasOwn(v, k)) Created((m) => ({ ...m, [k]: Date.now() }));
    const time = Date.now();
    if (v[k] != null && time - (snapTimes.current.get(k) || 0) > 60000) {
      snapTimes.current.set(k, time);
      snapshot(k, v[k], "edit");
    }
    if (k in conflicts) snapshot(k, txt, "conflict");
    V((old) => ({ ...old, [k]: txt }));
    if (!(k in conflicts)) void write(k, txt);
  }
  function add(key: string, body = "", tab = false) {
    if (!key.trim() || key.endsWith("/")) return;
    if (!/\.(md|canvas|base)$/i.test(key)) key += ".md";
    if (keys.includes(key)) return navigate(key, tab);
    if (keys.some((k) => k.toLowerCase() === key.toLowerCase()))
      return Err("A file with that name already exists.");
    if (!valid(key)) return;
    if (personal && !validPath(key)) return Err("Use a shorter name without reserved characters.");
    edit(key, body);
    navigate(key, tab);
    Fold((f) => f.filter((x) => !key.startsWith(x + "/")));
  }
  function valid(k: string) {
    if (
      k
        .split("/")
        .some((n) => !n.trim() || n.startsWith(".") || /[\\:*?"<>|]/.test(n))
    ) {
      Err("Enter a valid path inside the vault.");
      return false;
    }
    return true;
  }
  function go(n: string, tag = false, tab = false, from = id) {
    if (tag) {
      find("tag:" + n);
      return;
    }
    if (/^[a-z][\w+.-]*:/i.test(n)) return;
    const [note, h] = n.split("#");
    const k = note ? resolve(v, n, from) : from;
    if (k) navigate(k, tab);
    else if (note) {
      let name = note;
      try {
        name = decodeURIComponent(note);
      } catch {}
      if (name.startsWith("./")) name = folder(from) + name.slice(2);
      const asset =
        attachments.find(
          (key) =>
            key.toLowerCase() === name.toLowerCase() ||
            (folder(from) + name).toLowerCase() === key.toLowerCase(),
        ) ||
        attachments.find(
          (key) => key.split("/").at(-1)?.toLowerCase() === name.toLowerCase(),
        );
      if (asset) {
        Page(
          h?.startsWith("page=")
            ? { path: asset, page: parseInt(h.slice(5)) || 1 }
            : null,
        );
        return navigate(asset, tab);
      }
      if (
        /\.(png|pdf|webp|gif|mp[34]|jpe?g|wav|ogg|svg|webm|mov|avif|m4a|flac|ogv)$/i.test(
          name,
        )
      )
        return Err("Attachment unavailable: " + name);
      add(name);
    }
    if (h) setTimeout(() => jump(h), 75);
  }
  function jump(h: string) {
    try {
      h = decodeURIComponent(h);
    } catch {}
    const needle = h.trim().toLowerCase(),
      e = editor.current;
    if (e) {
      const index = e.state.doc
        .toString()
        .split("\n")
        .findIndex((line) =>
          needle.startsWith("^")
            ? line.trimEnd().toLowerCase().endsWith(needle)
            : /^#{1,6}\s/.test(line) &&
              line
                .replace(/^#+\s+|\s+#+$/g, "")
                .trim()
                .toLowerCase() === needle,
        );
      if (index >= 0) scrollToLine(index + 1);
    } else
      Array.from(
        document.querySelectorAll<HTMLElement>(
          ".note .reading :is(h1,h2,h3,h4,h5,h6,[data-block])",
        ),
      )
        .find((x) =>
          needle.startsWith("^")
            ? x.dataset.block?.replace(/^\^/, "").toLowerCase() ===
              needle.slice(1)
            : x.innerText.trim().toLowerCase() === needle,
        )
        ?.scrollIntoView({ block: "center" });
  }
  function scrollToLine(line: number) {
    const e = editor.current;
    if (!e || line < 1 || line > e.state.doc.lines) return;
    const anchor = e.state.doc.line(line).from;
    e.dispatch({
      selection: { anchor },
      effects: EditorView.scrollIntoView(anchor, { y: "center" }),
    });
  }
  useEffect(() => {
    if (!scrollLine || scrollLine.key !== id) return;
    const t = setTimeout(() => {
      const prefix = editor.current && editorPrefix.get(editor.current);
      scrollToLine(
        Math.max(1, scrollLine.line - (prefix?.match(/\n/g)?.length ?? 0)),
      );
      ScrollLine(null);
    }, 65);
    return () => clearTimeout(t);
  }, [scrollLine, id]);
  function find(query?: string) {
    const e = editor.current,
      range = e?.state.selection.main;
    if (query !== undefined) Search(query);
    else if (e && range && !range.empty)
      Search(e.state.sliceDoc(range.from, range.to));
    Side("Search");
    revealTool(":Search");
    setTimeout(() => {
      focusSearch.current?.focus();
      focusSearch.current?.select();
    }, 50);
  }
  function fillVacatedGroup() {
    if (phone || full) return false;
    const sibling = dock.current?.promoteSibling();
    if (sibling) {
      Tabs(sibling.tabs);
      ID(sibling.active);
      if (files.includes(sibling.active)) FocusPath(sibling.active);
      return true;
    }
    if (second && second in v) {
      Tabs([second]);
      ID(second);
      FocusPath(second);
      Mode(secondMode);
      Second("");
      Horizontal(false);
      return true;
    }
    if (graph && core.enabled("Graph view")) {
      G(false);
      Tabs([":graph"]);
      ID(":graph");
      return true;
    }
    return false;
  }
  function close(k: string) {
    if (isTool(k)) rails.restore(k);
    if (k) Closed((c) => [k, ...c.filter((x) => x !== k)].slice(0, 20));
    Pin((p) => p.filter((x) => x !== k));
    const t = tabs.filter((x) => x !== k);
    if (tabs.includes(k) && !t.length && fillVacatedGroup()) return;
    Tabs(t);
    if (k === id) ID(t[tabs.indexOf(k)] || t.at(-1) || "");
  }
  function rename(k: string, n: string) {
    n = n.trim();
    const ext = k.slice(k.lastIndexOf("."));
    if (!n.toLowerCase().endsWith(ext.toLowerCase())) n += ext;
    return moveMany([[k, n]]);
  }
  function moveFolder(from: string, to: string) {
    if (from === to || !valid(to)) return;
    const norm = (k: string) => k.normalize("NFC").toLowerCase();
    const prefix = from + "/",
      target = norm(to);
    const known = new Set(folders);
    for (const entry of [...files, ...folders]) {
      let dir = folder(entry).slice(0, -1);
      while (dir) {
        known.add(dir);
        dir = folder(dir).slice(0, -1);
      }
    }
    if (!known.has(from)) return Err("Folder is missing.");
    if (target.startsWith(norm(prefix)))
      return Err("A folder cannot contain itself.");
    if (
      [...known].some((k) => norm(k) === target) ||
      files.some((k) => norm(k) === target || target.startsWith(norm(k) + "/"))
    )
      return Err("A file or folder with this name already exists.");
    if (attachments.some((k) => k.startsWith(prefix)))
      return Err(
        "Folders containing attachments must be moved in your file manager.",
      );
    const dirs = [...known]
      .filter((k) => k === from || k.startsWith(prefix))
      .sort((a, b) => a.length - b.length);
    const rewrite = (k: string) =>
      k === from || k.startsWith(prefix) ? to + k.slice(from.length) : k;
    return moveMany(
      keys.filter((k) => k.startsWith(prefix)).map((k) => [k, rewrite(k)]),
      { from, to, dirs, rewrite },
    );
  }
  function moveMany(
    pairs: [string, string][],
    tree?: {
      from: string;
      to: string;
      dirs: string[];
      rewrite: (k: string) => string;
    },
  ) {
    return exclusive(async () => {
      let next = v;
      const map = new Map<string, string>();
      for (const [k, n] of pairs) {
        if (!(k in v)) return Err("Attachment files are read-only.");
        if (!valid(n)) return;
        if (personal && !validPath(n)) return Err("Choose a shorter path without reserved names.");
        if (k !== n) {
          map.set(k, n);
        }
      }
      if (!map.size && !tree) return;
      // Index read-only assets as resolution targets while rewriting relative links.
      const indexed = attachments.length
        ? { ...v, ...Object.fromEntries(attachments.map((k) => [k, ""])) }
        : v;
      next = renameMany(indexed, Array.from(map));
      for (const k of attachments) delete next[k];
      const writes = Object.keys(next).filter((k) => next[k] !== v[k]);
      if (disk) {
        if (tree)
          await checkFolder(tree.from, tree.to, tree.dirs, [...map.keys()]);
        await preflight([...writes, ...map.keys()]);
        if (map.size) {
          await journalMove(vaultKey, v, next);
          Pending(true);
        }
        if (tree)
          for (const dir of tree.dirs) await createDir(tree.rewrite(dir));
      }
      const staged = { ...v },
        source = new Map([...map].map(([a, b]) => [b, a]));
      // New files are written first. Originals remain until all referring files are saved.
      for (const k of [
        ...source.keys(),
        ...writes.filter((k) => !source.has(k)),
      ]) {
        if (!(await write(k, next[k], source.get(k)))) {
          V(staged);
          return;
        }
        staged[k] = next[k];
      }
      for (const k of map.keys()) {
        if (!(await write(k, null))) {
          V(staged);
          return;
        }
        delete staged[k];
      }
      try { moveStudy(vaultKey,map) } catch { Err("Could not move flashcard progress.") }
      const mapped = (k: string) => map.get(k) || k;
      const mapList = (list: string[]) => list.map(mapped);
      Tabs(mapList);
      rails.rename(map);
      dock.current?.rename(map);
      FocusPath(mapped(focusPath));
      FixedRoot(mapped(fixedRoot));
      Stars(mapList);
      Pin(mapList);
      Recent(mapList);
      Past(mapList);
      Future(mapList);
      Closed(mapList);
      ID(mapped(id));
      Second(mapped(second));
      V(next);
      if (tree) {
        const movedDirs = tree.dirs.map(tree.rewrite);
        Folders((f) => [...new Set([...f.map(tree.rewrite), ...movedDirs])]);
        Fold((f) =>
          f.map(tree.rewrite).filter((dir) => !tree.to.startsWith(dir + "/")),
        );
      }
      if (disk && map.size) {
        await finishMove(vaultKey);
        Pending(false);
      }
      Created((c) =>
        Object.fromEntries(
          Object.entries(c).map(([k, val]) => [mapped(k), val]),
        ),
      );
      Modified((m) => ({
        ...Object.fromEntries(
          Object.entries(m).map(([k, val]) => [mapped(k), val]),
        ),
        ...Object.fromEntries(writes.map((k) => [k, Date.now()])),
      }));
      if (disk && tree) {
        for (const dir of tree.dirs.slice().reverse()) {
          try {
            await removeEmpty(dir);
          } catch {
            Folders((f) => [...new Set([...f, dir])]);
            Err(
              "Files moved. The original folder changed or could not be removed. Reload the vault to review it.",
            );
            break;
          }
        }
      }
    });
  }
  function removeMany(list: string[]) {
    if (list.some((k) => !(k in v)))
      return Err("Attachment files are read-only.");
    if (
      !confirm(
        "Move " +
          (list.length === 1 ? list[0] : list.length + " files") +
          " to trash?",
      )
    )
      return;
    void exclusive(async () => {
      if (disk) await preflight(list);
      const next = { ...v };
      for (const k of list) await saveVersion(vaultKey, k, v[k], "trash");
      for (const k of list) {
        if (!(await write(k, null))) break;
        delete next[k];
      }
      const keep = (t: string[]) =>
        t.filter((k) => k in next || canRestore(k) || attachments.includes(k));
      V(next);
      Tabs(keep);
      Stars(keep);
      Pin(keep);
      Recent(keep);
      Closed(keep);
      if (!(second in next)) Second("");
      if (!keep([id]).length) ID(keep(tabs).at(-1) || "");
    });
  }
  function makeFolder(k: string) {
    void exclusive(async () => {
      if (disk) await createDir(k);
      Folders((f) => [...new Set([...f, k])]);
      Fold((f) => f.filter((x) => x !== k && !k.startsWith(x + "/")));
    });
  }
  const importActions: Action[] = [
    ["Import files", () => dialog("Import files")],
  ];
  async function openVault(refresh: boolean, device: boolean | "account" = false) {
    if (
      refresh &&
      changed.length &&
      !confirm(
        "Reload disk files and discard unsaved changes? Export a ZIP first if you need to keep them.",
      )
    )
      return;
    return exclusive(async () => {
      if (!disk && !flushLocal()) return;
      const d = await (refresh ? readVault() : device === "account" ? loadAccount() : device ? loadDevice() : load());
      if (!d) return;
      External("");
      positions.current.clear();
      Generation((n) => n + 1);
      Assets(d.attachments || []);
      const user = read("session:" + d.key, {});
      const available = (xs: string[] = []) =>
        xs.filter(
          (k) =>
            Object.hasOwn(d.files, k) ||
            d.attachments.includes(k) ||
            canRestore(k),
        );
      const k =
        available([user.id])[0] ||
        Object.keys(d.files).sort()[0] ||
        d.attachments[0] ||
        "";
      Second("");
      Full(false);
      if (!refresh) Storage(device === "account" ? "account" : device ? "device" : "folder");
      Disk(d.name || "Vault");
      VaultKey(refresh ? vaultKey : d.key);
      Source({ themes: d.themes || [], snippets: d.snippets || [] });
      Created(d.created);
      Modified(d.modified);
      Folders(d.folders);
      Fold(user.fold || []);
      V(d.files);
      ID(k);
      Tabs([...new Set([...available(user.tabs), k].filter(Boolean))]);
      Pin(available(user.pinned));
      Recent(available(user.recent));
      Marks(user.marks || []);
      Queries(user.queries || []);
      Stars(available(user.stars));
      Workspace(read("layouts:" + d.key, {}));
      Search("");
      Side("Files");
      if (phone) {
        Left(false);
        Right(false);
      }
      Closed([]);
      Past([]);
      Future([]);
      Conflicts({});
      Err("");
      M("");
      G(false);
    }, refresh);
  }
  async function exportMedia() {
    try {
      const data: Record<string, Uint8Array> = Object.fromEntries(
        keys.map((k) => [k, strToU8(v[k])]),
      );
      let total = Object.values(data).reduce((n, x) => n + x.length, 0);
      for (const k of attachments) {
        const url = await getAttachment(k);
        if (!url) throw Error("Could not read " + k + ". Export stopped.");
        try {
          const blob = await (await fetch(url)).blob();
          total += blob.size;
          if (total > 150 * 1024 * 1024)
            throw Error(
              "This archive exceeds 150 MiB. Back up the original folder separately.",
            );
          data[k] = new Uint8Array(await blob.arrayBuffer());
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      await exportVault(new Blob([new Uint8Array(zipSync(data, {level: 0}))],
        {type:"application/zip"}), name+" with attachments.zip");
    } catch (err: any) {
      Err(err.message);
    }
  }
  async function exportEarlier(store: string, number: number) {
    const previous = initialNotes(store);
    if (previous.invalid || Object.keys(previous.notes).some(k => !validPath(k))) {
      M("");
      return Err("Unable to export this earlier workspace safely. Its original data is unchanged.");
    }
    try {
      const files = Object.entries(previous.notes).map(([k, text]) => [k, strToU8(text)]);
      const archive = zipSync(Object.fromEntries(files));
      await exportVault(new Blob([new Uint8Array(archive)], { type: "application/zip" }),
        "Earlier browser notes " + number + ".zip");
    } catch (e: any) {
      M("");
      Err(e.message || "Export cancelled.");
    }
  }
  async function download() {
    try {
      const archive = zipSync(Object.fromEntries(keys.map(k=>[k,strToU8(v[k])])));
      await exportVault(new Blob([new Uint8Array(archive)], {type:"application/zip"}), name+".zip");
    } catch (error:any) {
      Err(error.message || "Export cancelled.");
    }
  }
  function bookmark(k: string) {
    Stars(stars.includes(k) ? stars.filter((x) => x !== k) : [...stars, k]);
  }
  function insert(text: string, wrap = false) {
    const e = secondEditor.current?.hasFocus
      ? secondEditor.current
      : editor.current;
    if (!e) return;
    const { from, to } = e.state.selection.main;
    e.dispatch({
      changes: {
        from,
        to,
        insert: wrap ? text + e.state.doc.sliceString(from, to) + text : text,
      },
      selection: { anchor: wrap ? to + text.length : from + text.length },
    });
    e.focus();
  }
  const dailyPath = (prefs.dailyFolder ?? "Daily").replace(/\/+$/, "");
  function dated(delta = 0, unique = false) {
    const date = new Date();
    date.setDate(date.getDate() + delta);
    const directory = unique ? prefs.uniqueFolder || "" : dailyPath;
    const name = dateString(
      unique ? "YYYYMMDDHHmmss" : prefs.dailyFormat || "YYYY-MM-DD",
      date,
    );
    let path = (directory ? directory + "/" : "") + name;
    if (unique) {
      const start = path;
      let x = 2;
      while (path + ".md" in v) path = start + " " + x++;
    }
    const template = unique ? prefs.uniqueTemplate : prefs.dailyTemplate;
    add(
      path + ".md",
      renderTemplate(v[template] || "", title(path), date),
      unique,
    );
  }
  const daily = () => dated();
  function extract() {
    const e = editor.current,
      range = e?.state.selection.main;
    if (!md || !e || !range || range.empty)
      return Err("Select the text to extract in the editor first.");
    const suggestion = e.state
      .sliceDoc(range.from, range.to)
      .split("\n")[0]
      .replace(/^#+\s*|[\\/:*?"<>|]/g, "")
      .slice(0, 56);
    dialog("Extract selection", folder(id) + suggestion);
  }
  function compose(n: string) {
    const e = editor.current,
      r = e?.state.selection.main;
    if (!e || !r || r.empty) return;
    const path = /\.md$/i.test(n) ? n : n + ".md";
    if (keys.some((k) => k.toLowerCase() === path.toLowerCase()))
      return Err("Choose a new note name.");
    const text = e.state.sliceDoc(r.from, r.to);
    M("");
    void exclusive(async () => {
      const link = "[[" + path.replace(/\.md$/i, "") + "]]";
      const replacement =
        e.state.sliceDoc(0, r.from) + link + e.state.sliceDoc(r.to);
      const body =
        (editorPrefix.get(e) || "") +
        (s.includes("\r\n")
          ? replacement.replaceAll("\n", "\r\n")
          : replacement);
      const next = { ...v, [path]: text, [id]: body };
      if (disk) {
        await preflight([path, id]);
        await journalMove(vaultKey, v, next);
        Pending(true);
        if (!(await write(path, text))) return;
        if (!(await write(id, body))) {
          V({ ...v, [path]: text });
          return;
        }
      }
      snapshot(id, v[id], "edit");
      V(next);
      G(false);
      Second(path);
      SecondMode("Read");
      Horizontal(false);
      if (disk) {
        await finishMove(vaultKey);
        Pending(false);
      }
    });
  }
  const toggleGraph = () => {
    if (!core.enabled("Graph view")) return;
    if (phone && id === ":graph") {
      close(id);
      return;
    }
    if (phone) {
      Left(false);
      Right(false);
      G(!graph);
      Full(!graph);
      return;
    }
    if (id === ":graph") {
      close(id);
      return;
    }
    if (!core.enabled("Graph view")) return;
    Second("");
    if (graph && full) Full(false);
    else if (graph) G(false);
    else {
      G(true);
      Full(innerWidth < 960);
    }
  };
  function toggleMode() {
    if (mode === "Read") Mode(closedMode);
    else {
      ClosedMode(mode);
      Mode("Read");
    }
  }
  function showGraph(local: boolean) {
    if (!local) {
      mainGraph();
      return;
    }
    const note = md ? id : [activePath, ...recent, ...files].find(k => /\.md$/i.test(k) && files.includes(k));
    if (!note) {
      Err("Open a note to see its local graph.");
      return;
    }
    if (full) Full(false);
    if (note !== id) navigate(note, true);
    pref("floatingGraph", true);
    showPreview("");
  }
  const fileActions = (k: string): Action[] =>
    !(k in v)
      ? [
          ["Open in new tab", () => navigate(k, true)],
          ["Copy path", () => navigator.clipboard.writeText(k)],
          [
            stars.includes(k) ? "Remove bookmark" : "Bookmark",
            () => bookmark(k),
          ],
        ]
      : [
          ["Open in new tab", () => navigate(k, true)],
          ...(/\.md$/i.test(k)
            ? [
                [
                  "Split down",
                  () => {
                    G(false);
                    Full(false);
                    Horizontal(true);
                    Second(k);
                    SecondMode("Read");
                  },
                ] as Action,
              ]
            : []),
          ...(/\.md$/i.test(k)
            ? [
                [
                  "Split right",
                  () => {
                    G(false);
                    Full(false);
                    Horizontal(false);
                    Second(k);
                    SecondMode("Read");
                  },
                ] as Action,
              ]
            : []),
          [
            "Rename or move",
            () => {
              Target(k);
              dialog("Rename or move", k);
            },
          ],
          [
            "Duplicate",
            () => {
              let x = 1,
                name;
              do {
                name = k.replace(
                  /(\.[^.]+)$/,
                  " copy" + (x > 1 ? " " + x : "") + "$1",
                );
                x++;
              } while (name in v);
              add(name, v[k], true);
            },
          ],
          [
            stars.includes(k) ? "Remove bookmark" : "Bookmark",
            () => bookmark(k),
          ],
          ["Copy path", () => navigator.clipboard.writeText(k)],
          ["Delete", () => removeMany([k])],
        ];
  function reopen() {
    const k = closed.find((x) => files.includes(x) || canRestore(x));
    if (k) {
      if (isTool(k)) rails.remove(k);
      navigate(k, true, true, true);
      Closed((c) => c.filter((x) => x !== k));
    }
  }
  function closeMany(keep: string[]) {
    for (const k of tabs) if (!keep.includes(k) && isTool(k)) rails.restore(k);
    Closed((c) => [...tabs.filter((k) => !keep.includes(k)), ...c]);
    if (tabs.length && !keep.length && fillVacatedGroup()) return;
    Tabs(keep);
    if (!keep.includes(id)) ID(keep.at(-1) || "");
  }
  const localPin: Action = [
    files.includes(fixedRoot) ? "Unpin local graph" : "Pin local graph",
    () => FixedRoot(files.includes(fixedRoot) ? "" : id),
  ];
  const tabActions = (k: string): Action[] => [
    [pinned.includes(k) ? "Unpin" : "Pin", () => togglePin(k)],
    [
      "Move to left sidebar",
      () => {
        detach(k, "-tab");
        rails.place(k, "left");
      },
    ],
    [
      "Move to right sidebar",
      () => {
        detach(k, "-tab");
        rails.place(k, "right");
      },
    ],
    ["Close tab", () => close(k)],
    [
      "Close other tabs",
      () => closeMany(tabs.filter((x) => x === k || pinned.includes(x))),
    ],
    [
      "Close tabs to the right",
      () =>
        closeMany(
          tabs.filter((x, i) => i <= tabs.indexOf(k) || pinned.includes(x)),
        ),
    ],
    [
      "Close all unpinned tabs",
      () => closeMany(tabs.filter((x) => pinned.includes(x))),
    ],
    ["Reopen closed tab", reopen],
    ...(virtual(k) ? [] : fileActions(k)),
  ];
  const mergedMedia = useRef<Vault>({});
  const syncOptions: SyncProps = {
    vaultKey,
    enabled: !!disk && !personal,
    onError: Err,
    runExclusive: async (task) => {
      if (
        external ||
        pending ||
        changed.length ||
        busy ||
        blocking.current ||
        recording.active ||
        importing
      )
        throw Error(
          "Complete pending changes and reload external edits before syncing.",
        );
      let failure: unknown;
      await exclusive(async () => {
        try {
          await task();
        } catch (e) {
          failure = e;
        }
      });
      if (failure) throw failure;
    },
    collect: async () => {
      await inspectVault();
      const media = await collectMedia(attachments);
      mergedMedia.current = media;
      return { ...v, ...media };
    },
    apply: async (files) => {
      if (v !== latest.current.v)
        throw Error("Notes changed during sync. Retry.");
      const { notes, incoming } = unpack(files, mergedMedia.current);
      mergedMedia.current = {};
      const updates = Object.keys(notes).filter((k) => v[k] !== notes[k]);
      const removed = keys.filter((k) => !Object.hasOwn(notes, k));
      if (!updates.length && !removed.length && !incoming.size) return;
      await inspectVault();
      await preflight([...keys, ...updates]);
      for (const k of [...updates, ...removed])
        if (k in v)
          await saveVersion(vaultKey, k, v[k], k in notes ? "edit" : "trash");
      await journalMove(vaultKey, v, notes);
      Pending(true);
      for (const [key, blob] of incoming) {
        await saveAttachment(key, blob);
        Assets((a) => [...a, key]);
      }
      for (const k of [...updates, ...removed]) {
        if (!(await write(k, notes[k] ?? null)))
          throw Error(
            "Could not save " + k + ". Check recovery and reload the vault.",
          );
      }
      V(notes);
      const now = Date.now();
      Created((c) => ({
        ...c,
        ...Object.fromEntries(
          updates.filter((k) => !(k in v)).map((k) => [k, now]),
        ),
      }));
      Modified((m) => ({
        ...m,
        ...Object.fromEntries(updates.map((k) => [k, now])),
      }));
      const keep = (k: string) => !removed.includes(k);
      const active = id && keep(id) ? id : Object.keys(notes).sort()[0] || Object.keys(files)[0] || "";
      ID(active);
      Tabs((t) => [...new Set([...t.filter(keep), active].filter(Boolean))]);
      Pin((p) => p.filter(keep));
      if (!keep(second)) Second("");
      Folders((old) => [
        ...new Set([
          ...old,
          ...Object.keys(files).flatMap((k) =>
            k
              .split("/")
              .slice(0, -1)
              .map((_, i) =>
                k
                  .split("/")
                  .slice(0, i + 1)
                  .join("/"),
              ),
          ),
        ]),
      ]);
      await finishMove(vaultKey);
      Pending(false);
    },
  };
  const sync = useSync(syncOptions);
  const accountSync = useAccountSync({
    ...syncOptions,
    // Per-note sync stores attachments separately, so only memory bounds the total.
    collect: async () => {
      await inspectVault();
      const media = await collectMedia(attachments, 256 * 1024 * 1024);
      mergedMedia.current = media;
      return { ...v, ...media };
    },
    enabled: personal,
    ready: !(opening || busy || locked || pending || external || changed.length || importing || recording.active || modal === "Import files"),
    version: useMemo(() => ({v, attachments}), [v, attachments]),
  });
  const syncLabel = personal ? "Account sync" : "Encrypted sync";
  // On the account site (fillament.xyz and the desktop app that wraps it) notes
  // live only in the account: folder and on-device vaults aren't offered.
  // Offline and self-hosted builds keep folder vaults.
  const vaultChoices: Action[] =
    cloudAccount && !personal ? [["My notes", () => openVault(false, "account")]] : [];
  const folderVault: Action[] = cloudAccount ? [] : [["Open folder as vault", () => openVault(false)]];
  function openSync() {
    if (personal) return dialog("Account sync");
    M("");
    if (phone) {
      Left(false);
      Right(false);
    }
    sync.open();
  }
  function installApp() {
    if (promptInstall.current) {
      void promptInstall.current.prompt();
      promptInstall.current = null;
    } else dialog("Install app");
  }
  async function createCanvasNote(key: string, body: string) {
    if (!/\.md$/i.test(key)) key += ".md";
    if (!valid(key) || files.some((k) => k.toLowerCase() === key.toLowerCase()))
      return false;
    let ok = false;
    await exclusive(async () => {
      if (disk) {
        await preflight([key]);
        if (!(await write(key, body))) return;
      }
      V((old) => ({ ...old, [key]: body }));
      Created((old) => ({ ...old, [key]: Date.now() }));
      Modified((old) => ({ ...old, [key]: Date.now() }));
      ok = true;
    });
    return ok;
  }
  useEffect(() => {
    const writeNow = () => {
      if (!disk) flushLocal();
    };
    window.addEventListener("slate:write", writeNow);
    return () => window.removeEventListener("slate:write", writeNow);
  });
  const views: Action[] = [
    ["Reading view", () => Mode("Read")],
    ["Live preview", () => Mode("Live")],
    ["Source mode", () => Mode("Source")],
    ["Open local graph", () => showGraph(true)],
    ["Open global graph", () => showGraph(false)],
    ["Open graph view", mainGraph, "Ctrl G"],
    ["Toggle graph split", toggleGraph],
    [
      "Show backlinks",
      () => {
        Info("Backlinks");
        revealTool(":Backlinks");
      },
    ],
    [
      "Show outline",
      () => {
        Info("Outline");
        revealTool(":Outline");
      },
    ],
  ];
  const bindingActions: Action[] = (["Standard", "Vim", "Helix"] as const).map(
    (label) => [
      "Use " + label + " keybindings",
      () => {
        pref("keybindings", label.toLowerCase());
        if (mode === "Read") Mode("Live");
        window.setTimeout(() => editor.current?.focus(), 30);
      },
    ],
  );
  const allCommands: Action[] = [
    ["Open AI chat", openChat],
    ...(core.enabled("AI chat")
      ? [
          [
            "New AI chat tab",
            () => showChat(newChatId(), undefined, true),
          ] as Action,
        ]
      : []),
    [
      "Toggle floating local graph",
      () => {
        if (prefs.floatingGraph || previewRoot === id) {
          pref("floatingGraph", false);
          FixedRoot("");
        } else showGraph(true);
        showPreview("");
      },
    ],
    ...bindingActions,
    ["Open graph in main tabs", mainGraph],
    [
      "Reset sidebar layout",
      () => {
        for (const n of [
          ":Files",
          ":Search",
          ":Bookmarks",
          ":Outline",
          ":Tags",
          ":Backlinks",
          ":Outgoing links",
          ":Properties",
          ":Footnotes",
        ])
          dock.current?.remove(n);
        Tabs((t) => t.filter((k) => !isTool(k)));
        if (isTool(id)) ID(activePath);
        rails.reset();
        Left(true);
        Right(!phone);
      },
    ],
    ["New tab", newTab],
    ["Open tabs", () => dialog("Open tabs")],
    ...(sync.available && !personal ? [[syncLabel, openSync] as Action] : []),
    ...(hosted && !accountId ? [["Install app", installApp] as Action] : []),
    ...vaultChoices,
    ["Core plugins", () => dialog("Core plugins")],
    ["Create new note", () => dialog("New note"), "Ctrl N"],
    ["Reopen closed tab", reopen, "Ctrl Shift T"],
    ["Toggle left sidebar", () => Left(!left)],
    ["Toggle right sidebar", () => Right(!right)],
    ...(id && !virtual(id)
      ? [
          [
            pinned.includes(id) ? "Unpin current tab" : "Pin current tab",
            () => togglePin(id),
          ] as Action,
        ]
      : []),
    ["Quick switcher", () => dialog("Open note"), "Ctrl O"],
    ["Open today’s daily note", daily],
    ["Open yesterday’s daily note", () => dated(-1)],
    ["Open tomorrow’s daily note", () => dated(1)],
    ["Create unique note", () => dated(0, true)],
    ["Extract selection to new note", extract],
    ["Insert current date", () => insert(today())],
    ["Insert current time", () => insert(dateString("HH:mm", new Date()))],
    ["Toggle reading view", toggleMode, "Ctrl E"],
    [
      "Show properties",
      () => {
        Info("Properties");
        revealTool(":Properties");
      },
    ],
    [
      "Show footnotes",
      () => {
        Info("Footnotes");
        revealTool(":Footnotes");
      },
    ],
    ["Create new canvas", () => dialog("New canvas")],
    ["Create new base", () => dialog("New base")],
    ...["Default", ...themes.themes.map((t) => t.name)].map(
      (n) => ["Change theme · " + n, () => themes.select(n)] as Action,
    ),
    ["Save workspace", () => dialog("Save workspace")],
    ...Object.keys(workspace).map(
      (n) => ["Load workspace · " + n, () => layout(n)] as Action,
    ),
    [
      "Open random note",
      () => {
        const notes = keys.filter((k) => /\.md$/i.test(k));
        if (notes.length)
          navigate(notes[Math.floor(Math.random() * notes.length)]);
      },
    ],
    [
      "Search in all files",
      () => {
        find();
      },
      "Ctrl Shift F",
    ],
    ...views,
    ...(id && !virtual(id) ? fileActions(id) : []),
    [
      recording.active ? "Stop recording" : "Start audio recording",
      recording.toggle,
    ],
    [
      "Insert attachment",
      () => {
        if (!disk || !md)
          return Err("Open a Markdown note in a folder vault first.");
        fileInput.current?.click();
      },
    ],
    ["Insert template", () => dialog("Templates")],
    ["File recovery", () => dialog("Recovery")],
    [
      "Start presentation",
      () => {
        Slide(0);
        dialog("Slides");
      },
    ],
    [
      "Print or save as PDF",
      () => {
        Mode("Read");
        Full(false);
        setTimeout(() => window.print(), 150);
      },
    ],
    ...(disk
      ? [["Reload vault from disk", () => openVault(true)] as Action]
      : []),
    ...(desktop?.openWeb
      ? [["Web viewer", () => dialog("Web viewer", "https://")] as Action]
      : []),
    ...folderVault,
    ...importActions,
    ["Agent memory",()=>showMemory({})],
    ["Study flashcards", () => study("local")],
    ["Export notes as ZIP", download],
    ...(disk
      ? [["Export notes and attachments as ZIP", exportMedia] as Action]
      : []),
    ["Hotkeys", () => dialog("Hotkeys")],
    ["Settings", () => dialog("Settings"), "Ctrl ,"],
  ];
  const commands = allCommands.filter(([n]) => core.enabled(n));
  const hotkeys = useHotkeys(commands, !modal && !locked && !studying && !memory);
  const isPrompt = ["Commands", "Templates", "Open note"].includes(modal);
  const pinnedCommands: string[] = Array.isArray(prefs.pinnedCommands)
    ? prefs.pinnedCommands.filter((n: unknown) => typeof n === "string")
    : [];
  const switchExtras = useMemo(() => {
    const aliases: [string, string][] = [];
    const unresolved = new Set<string>();
    if (modal === "Open note") {
      const assets = new Set(
        attachments.flatMap((k) => [
          k.toLowerCase(),
          k.split("/").at(-1)!.toLowerCase(),
        ]),
      );
      for (const k of keys) {
        if (!/\.md$/i.test(k)) continue;
        if (v[k].startsWith("---")) {
          const front = props(v[k]),
            names = front.aliases ?? front.alias;
          for (const n of Array.isArray(names)
            ? names
            : typeof names === "string"
              ? names.split(",")
              : [])
            if (typeof n === "string" && n.trim() && n.trim() !== title(k))
              aliases.push([n.trim(), k]);
        }
        if (!prefs.showExistingOnly)
          for (const n of links(v[k])) {
            if (
              !resolve(v, n, k) &&
              !assets.has(n.toLowerCase()) &&
              !/^(?:\.|\/)/.test(n)
            )
              unresolved.add(n);
          }
      }
    }
    return { aliases, unresolved };
  }, [v, keys, attachments, modal, prefs.showExistingOnly]);
  const pickFile =
    (k: string): PromptItem[1] =>
    ({ ctrlKey, metaKey, altKey, button }) => {
      const newTab = ctrlKey || metaKey || button === 1;
      if (newTab && altKey && !phone && dock.current) dock.current.split(k);
      else if (targetPane.current) targetPane.current(k);
      else navigate(k, newTab);
    };
  const picks: PromptItem[] = !isPrompt
    ? []
    : modal === "Commands"
      ? commands.map(([name, run]) => [name, () => run()])
      : modal === "Templates"
        ? keys
            .filter(
              (k) =>
                k.startsWith(
                  (prefs.templateFolder || "Templates").replace(/\/+$/, "") +
                    "/",
                ) && /\.md$/i.test(k),
            )
            .map((k) => [
              title(k),
              () => insert(renderTemplate(v[k], title(id))),
            ])
        : [
            ...Array.from(
              new Set([
                ...recent.filter((k) => Object.hasOwn(v, k)),
                ...keys,
                ...(prefs.showAttachments === false ? [] : attachments),
              ]),
            ).map((k): PromptItem => [title(k), pickFile(k), folder(k)]),
            ...switchExtras.aliases.map(([name, k]): PromptItem => [
              name,
              pickFile(k),
              k,
            ]),
            ...Array.from(switchExtras.unresolved, (n): PromptItem => [
              n,
              ({ ctrlKey, metaKey, button }) =>
                go(n, false, ctrlKey || metaKey || button === 1),
              "Unresolved link",
            ]),
          ];
  const slides =
    modal !== "Slides"
      ? []
      : s.replace(/^---\r?\n[\s\S]*?\n---\r?\n/, "").split(/\n---\r?\n/);
  useEffect(() => {
    window.onkeydown = (e) => {
      if (document.querySelector(".account-lock[open]")) return;
      if (locked) {
        e.preventDefault();
        return;
      }
      const ctrl = e.metaKey || e.ctrlKey,
        k = e.key.toLowerCase();
      if (modal === "Slides") {
        if (k === "arrowright") Slide(Math.min(slide + 1, slides.length - 1));
        if (k === "arrowleft") Slide(Math.max(slide - 1, 0));
      }
      if (
        modal ||
        e.defaultPrevented ||
        document.querySelector('[role="dialog"][data-state="open"]')
      )
        return;
      if (hotkeys.handle(e)) return;
      if (e.altKey && !ctrl && (k === "arrowleft" || k === "arrowright")) {
        e.preventDefault();
        document
          .querySelector<HTMLButtonElement>(
            k === "arrowleft"
              ? '[aria-label="Navigate back"]'
              : '[aria-label="Navigate forward"]',
          )
          ?.click();
        return;
      }
      if (ctrl) {
        if (!e.shiftKey && !e.altKey && /^[1-9]$/.test(k) && tabs.length) {
          const dest = k === "9" ? tabs.at(-1) : tabs[Number(k) - 1];
          if (dest) {
            e.preventDefault();
            navigate(dest);
            return;
          }
        }
        const actions: Record<string, () => void> = {
          n: () => dialog("New note"),
          o: () => dialog("Open note"),
          p: () => dialog("Commands"),
          g: mainGraph,
          e: toggleMode,
          ",": () => dialog("Settings"),
          w: () => close(id),
          t: e.shiftKey ? reopen : newTab,
          tab: () => {
            if (tabs.length)
              navigate(
                tabs[
                  (tabs.indexOf(id) + (e.shiftKey ? -1 : 1) + tabs.length) %
                    tabs.length
                ],
              );
          },
          s: () => {},
          b: () => insert("**", true),
          i: () => insert("*", true),
          ...(e.shiftKey
            ? {
                f: () => {
                  find();
                },
              }
            : {}),
        };
        if (actions[k]) {
          e.preventDefault();
          actions[k]();
        }
      }
      if (k === "f2" && id && id in v)
        fileActions(id).find((a) => a[0] === "Rename or move")![1]();
    };
    return () => {
      window.onkeydown = null;
    };
  });
  function resize(e: React.PointerEvent, target: "left" | "right" | "graph") {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget as HTMLElement;
    const pointer = e.pointerId;
    handle.setPointerCapture(pointer);
    handle.dataset.dragging = "true";
    handle.onlostpointercapture = () => {
      delete handle.dataset.dragging;
      handle.onpointermove = null;
      handle.onlostpointercapture = null;
    };
    handle.onpointermove = (m) => {
      if (m.pointerId !== pointer) return;
      if (target === "right") {
        RightWidth(Math.min(innerWidth * 0.6, Math.max(255, innerWidth - m.clientX)));
        return;
      }
      const graph = target === "graph";
      const b = area.current!.getBoundingClientRect();
      if (graph && second && horizontal)
        Split(
          Math.max(20, Math.min(80, (100 * (b.bottom - m.clientY)) / b.height)),
        );
      else if (graph)
        Split(
          Math.max(22, Math.min(75, (100 * (b.right - m.clientX)) / b.width)),
        );
      else W(Math.max(180, Math.min(520, m.clientX)));
    };
  }
  function row(k: string, pad = 0, extra = "", line = 0) {
    const Icon = k.endsWith(".canvas")
      ? I.LayoutDashboard
      : k.endsWith(".base")
        ? I.Table2
        : null;
    return (
      <Context.Root key={k}>
        <Context.Trigger asChild>
          <div
            className={"file " + (id === k ? "selected" : "")}
            title={k}
            style={{ paddingLeft: 12 + pad }}
            onClick={(e) => {
              if (line) {
                rememberQuery();
                ScrollLine({ key: k, line });
              }
              navigate(k, e.ctrlKey || e.metaKey);
            }}
            onAuxClick={() => navigate(k, true)}
          >
            {Icon && <Icon />}
            <span>{title(k)}</span>
            {extra && <small>{extra}</small>}
          </div>
        </Context.Trigger>
        <Context.Portal>
          <Context.Content className="menu">
            {fileActions(k).map(([n, f]) => (
              <Context.Item key={n} onSelect={() => setTimeout(f, 0)}>
                {n}
              </Context.Item>
            ))}
          </Context.Content>
        </Context.Portal>
      </Context.Root>
    );
  }
  const background = useDeferredValue(v);
  const contextPath = virtual(id) ? activePath : id;
  const backlinks = useMemo(
    () =>
      contextPath
        ? Object.keys(background).filter(
            (k) =>
              /\.md$/i.test(k) &&
              links(background[k]).some(
                (n) => resolve(background, n, k) === contextPath,
              ),
          )
        : [],
    [background, contextPath],
  );
  const tags = useMemo(
    () =>
      [
        ...new Set(
          Object.values(background).flatMap(
            (t) => t.match(/#[\p{L}\d_/-]+/gu) || [],
          ),
        ),
      ].sort(),
    [background],
  );
  const filtered = useMemo(
    () => (search ? runSearch(v, search, match) : { matches: [], error: "" }),
    [v, search, match],
  );
  const isBookmarked = marks.some(
    (m) => m.query === search && m.match === match,
  );
  function rememberQuery() {
    if (search.trim())
      Queries((xs) => [search, ...xs.filter((n) => n !== search)].slice(0, 12));
  }
  function utility(side: string) {
    return (
      <div className="pane-utility">
        {" "}
        {side === "Files" ? (
          <Explorer
            paths={files}
            id={id}
            folders={folders}
            fold={fold}
            foldTo={Fold}
            open={navigate}
            actions={(k) =>
              fileActions(k).filter(([name]) => core.enabled(name))
            }
            dialog={(name, key) => {
              if (name === "Rename folder" && key) Target(key);
              dialog(name, key);
            }}
            moveFolder={moveFolder}
            search={find}
            moveFiles={(files, dir) =>
              void moveMany(files.map((k) => [k, dir + k.split("/").pop()!]))
            }
            removeFiles={removeMany}
            created={created}
            modified={modified}
            pref={pref}
            prefs={prefs}
          />
        ) : side === "Bookmarks" ? (
          <>
            <h4>Bookmarks</h4>
            <div className="tree">
              {stars.filter((k) => files.includes(k)).map((k) => row(k))}
              {marks.map((m) => (
                <button
                  key={m.query + String(m.match)}
                  className="saved-query"
                  onClick={() => {
                    Match(m.match);
                    find(m.query);
                  }}
                >
                  <I.Search />
                  <span>{m.query}</span>
                  {m.match && <I.CaseSensitive />}
                </button>
              ))}
              {!stars.length && !marks.length && (
                <p>Right-click a file to bookmark it.</p>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="query">
              <div className="row">
                <input
                  aria-label="Search vault"
                  ref={focusSearch}
                  autoFocus
                  placeholder="Search…"
                  value={search}
                  onChange={(e) => Search(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      rememberQuery();
                      const hit = filtered.matches[0];
                      if (hit) {
                        navigate(hit.path);
                        ScrollLine({ key: hit.path, line: hit.line });
                      }
                    }
                  }}
                />
                {search && (
                  <Btn
                    name="Clear search"
                    icon={I.X}
                    on={() => {
                      Search("");
                      focusSearch.current?.focus();
                    }}
                  />
                )}
              </div>
              <div className="row search-options">
                <Btn
                  name="Match case"
                  icon={I.CaseSensitive}
                  active={match}
                  on={() => Match(!match)}
                />
                <Btn
                  name={
                    isBookmarked ? "Remove search bookmark" : "Bookmark search"
                  }
                  icon={I.Bookmark}
                  active={isBookmarked}
                  on={() => {
                    if (!search) return;
                    rememberQuery();
                    Marks(
                      isBookmarked
                        ? marks.filter(
                            (m) => m.query !== search || m.match !== match,
                          )
                        : [...marks, { query: search, match }],
                    );
                  }}
                />
                <Drop
                  name="Search operators"
                  items={[
                    "file:",
                    "path:",
                    "tag:",
                    "line:",
                    "section:",
                    "task-todo:",
                    "task-done:",
                    "content:",
                    "[property: value]",
                  ].map((t) => [
                    t,
                    () => {
                      Search(search + " " + t);
                      focusSearch.current?.focus();
                    },
                  ])}
                >
                  <I.ListFilter />
                </Drop>
                <i />
                <small>{search && filtered.matches.length + " files"}</small>
              </div>
            </div>
            <div className="tree">
              {filtered.error && <p role="alert">{filtered.error}</p>}
              {!search ? (
                <>
                  <p>Recent searches</p>
                  {queries.map((n) => (
                    <button
                      className="saved-query"
                      key={n}
                      onClick={() => Search(n)}
                    >
                      <I.History />
                      {n}
                    </button>
                  ))}
                  {!queries.length && (
                    <p>Try file:, path:, tag:, or a phrase in quotes.</p>
                  )}
                </>
              ) : (
                filtered.matches.map((hit) =>
                  row(hit.path, 0, hit.snippet, hit.line),
                )
              )}
              {search && !filtered.error && !filtered.matches.length && (
                <p>No matches found</p>
              )}
            </div>
          </>
        )}
      </div>
    );
  }
  const details = (info: string) => {
    const id = contextPath,
      s = v[id] || "";
    return (
      <div className="tree">
        <h4>{info}</h4>
        {info === "Properties" ? (
          <Properties path={id} v={v} edit={edit} search={find} />
        ) : info === "Footnotes" ? (
          <>
            {s.split("\n").map(
              (line, i) =>
                /^\[\^[^\]]+\]:/.test(line) && (
                  <button
                    className="foot-link"
                    key={i}
                    onClick={() => {
                      if (mode === "Read") Mode("Live");
                      ScrollLine({ key: id, line: i + 1 });
                    }}
                  >
                    {line}
                  </button>
                ),
            )}
            {!/^\[\^[^\]]+\]:/m.test(s) && <p>No footnotes found.</p>}
          </>
        ) : info === "Outline" ? (
          s
            .split("\n")
            .filter((l) => /^#+ /.test(l))
            .map((l, i) => (
              <div
                className="file"
                key={i}
                style={{ paddingLeft: l.indexOf(" ") * 12 }}
                onClick={() => jump(l.replace(/^#+ /, ""))}
              >
                {l.replace(/^#+ /, "")}
              </div>
            ))
        ) : info === "Tags" ? (
          tags.map((t) => (
            <div className="file" key={t} onClick={() => go(t, true)}>
              {t}
            </div>
          ))
        ) : info === "Outgoing links" ? (
          [...new Set(links(s))].map((n) => (
            <div className="file" key={n} onClick={() => go(n)}>
              {n}
            </div>
          ))
        ) : (
          <>
            <p>{backlinks.length} linked mentions</p>
            {backlinks.map((k) =>
              row(
                k,
                0,
                v[k].split("\n").find((l) => l.includes(title(id))),
              ),
            )}
            <p>Unlinked mentions</p>
            {id &&
              keys
                .filter(
                  (k) =>
                    k !== id &&
                    !backlinks.includes(k) &&
                    v[k].toLowerCase().includes(title(id).toLowerCase()),
                )
                .map((k) => row(k))}
          </>
        )}
      </div>
    );
  };
  function pane(k: string, region = "dock") {
    if (isChat(k))
      return core.enabled("AI chat") ? (
        <div
          key={k}
          className="chat-slot"
          data-chat-id={k}
          ref={(el) => book.attach(k, el)}
        />
      ) : (
        <div className="empty">Enable AI chat in Core plugins.</div>
      );
    if (k === ":graph") return graphView(k, region);
    if ([":Files", ":Search", ":Bookmarks"].includes(k))
      return utility(k.slice(1));

    if (virtual(k))
      return isBlank(k) ? (
        <div className="empty">
          <button onClick={() => dialog("Open note")}>Open note</button>
        </div>
      ) : (
        details(k.slice(1))
      );
    if (attachments.includes(k)) return <Attachment path={k} page={1} />;
    const args = {
      attachments,
      v,
      edit,
      open: navigate,
      s: v[k] || "",
      save: (text: string) => edit(k, text),
    };
    if (/\.canvas$/i.test(k))
      return <Board key={k} {...args} createNote={createCanvasNote} />;
    if (/\.base$/i.test(k))
      return (
        <Base
          key={k}
          {...args}
          created={created}
          modified={modified}
          path={k}
          createNote={(path: string, text: string) => add(path, text, true)}
        />
      );
    return (
      <div className="scroll view-content" data-focus-file={k}>
        <article>
          {prefs.inline && <h1>{title(k)}</h1>}
          <Editor
            {...editingPrefs}
            generation={generation}
            commands={commands}
            slash={!!prefs.slash}
            path={k}
            key={k}
            s={v[k] || ""}
            v={v}
            mode="Live"
            save={args.save}
            editor={refFor(k)}
            go={(n, t, b) => go(n, t, b, k)}
          />
        </article>
      </div>
    );
  }
  const other = second && second in v && !full && (
    <div
      data-focus-file={second}
      data-dock-target={second}
      className="group graphGroup"
      style={horizontal ? { height: split + "%" } : { width: split + "%" }}
    >
      <div className="divider" onPointerDown={(e) => resize(e, "graph")} />
      <div className="bar">
        <div
          className="tab current"
          draggable
          {...middleClose(() => Second(""))}
          onDragStart={(e) => dragPanel(e, second)}
        >
          <I.File />
          <span>{title(second)}</span>
          <i />
          <button aria-label="Close split" onClick={() => Second("")}>
            <I.X />
          </button>
        </div>
        <i />
        <Btn
          name="Switch split mode"
          icon={secondMode === "Read" ? I.Pencil : I.BookOpen}
          on={() => SecondMode(secondMode === "Read" ? "Live" : "Read")}
        />
        {!right && (
          <Btn
            name="Toggle right sidebar"
            icon={I.PanelRight}
            on={() => Right(true)}
          />
        )}
      </div>
      <div className="scroll view-content">
        <article>
          {prefs.inline && <h1>{title(second)}</h1>}
          <Editor
            {...editingPrefs}
            generation={generation}
            {...{ commands, slash: !!prefs.slash }}
            path={second}
            key={second}
            s={v[second]}
            v={v}
            mode={secondMode}
            save={(t) => edit(second, t)}
            editor={secondEditor}
            go={(name, tag, tab) => go(name, tag, tab, second)}
          />
        </article>
      </div>
    </div>
  );
  function graphView(k: string, region: string) {
    return (
      <>
        <Graph
          key={k}
          attachments={attachments}
          fileActions={fileActions}
          follow={go}
          created={created}
          vaultKey={vaultKey}
          v={v}
          instanceId="global"
          id={activePath}
          open={(key) => navigate(key, region === "main")}
        />
      </>
    );
  }
  const graphTab = graph && id !== ":graph" && (
    <div
      data-dock-target=":graph"
      className="group graphGroup"
      style={{ width: full ? "100%" : split + "%" }}
    >
      {!full && (
        <div className="divider" onPointerDown={(e) => resize(e, "graph")} />
      )}
      <div className="bar">
        <div
          className="tab current"
          draggable
          {...middleClose(() => {
            G(false);
            Full(false);
          })}
          onDragStart={(e) => dragPanel(e, ":graph")}
          onDoubleClick={mainGraph}
        >
          <I.GitFork className="rotate" />
          <span>Graph view</span>
          <i />
          <button
            aria-label="Close graph"
            onClick={() => {
              G(false);
              Full(false);
            }}
          >
            <I.X />
          </button>
        </div>
        {!full && (
          <Btn
            icon={I.Plus}
            name="Open file in graph pane"
            on={(e) => {
              const pane =
                e.currentTarget.closest<HTMLElement>("[data-dock-target]");
              dialog("Open note");
              if (pane)
                targetPane.current = (k) =>
                  dock.current?.openInSibling(pane, k);
            }}
          />
        )}
        <i />
        <Drop
          name="Graph tab menu"
          items={[
            ["Move graph to main tabs", mainGraph],
            [full ? "Restore split" : "Maximize graph", () => Full(!full)],
            [
              "Close graph",
              () => {
                G(false);
                Full(false);
              },
            ],
          ]}
        >
          <I.ChevronDown />
        </Drop>
        {!right && (
          <Btn
            icon={I.PanelRight}
            name="Toggle right sidebar"
            on={() => Right(true)}
          />
        )}
      </div>
      <Graph
        attachments={attachments}
        fileActions={fileActions}
        follow={go}
        created={created}
        vaultKey={vaultKey}
        v={v}
        id={id}
        open={(k) => {
          navigate(k);
          if (innerWidth < 960) G(false);
        }}
      />
    </div>
  );
  const vaultMenu = (
    <Drop
      name="Switch vault"
      items={[
        ...(disk
          ? [["Reload vault from disk", () => openVault(true)] as Action]
          : []),
        ...folderVault,
        ...vaultChoices,
        ...(sync.available && !personal ? [[syncLabel, openSync] as Action] : []),
        ...(hosted && !accountId
          ? [["Install app", installApp] as Action]
          : []),
        ["Export notes as ZIP", download],
        ...(disk
          ? [["Export notes and attachments as ZIP", exportMedia] as Action]
          : []),
        ...importActions,
      ]}
    >
      <strong title={name}>{name}</strong>
      <I.ChevronDown />
    </Drop>
  );
  const showLinks = () => {
    Info("Backlinks");
    if (right && rails.groups("right").some((g) => g.active === ":Backlinks"))
      Right(false);
    else revealTool(":Backlinks");
  };
  return (
    <BlobContext.Provider
      value={{
        look: readLook(prefs.blob),
        change: (v) => pref("blob", JSON.stringify(v)),
      }}
    >
      <Tooltip.Provider delayDuration={350}>
        <main
          inert={locked}
          onFocusCapture={(e) => {
            const path =
              e.target.closest<HTMLElement>("[data-focus-file]")?.dataset
                .focusFile;
            if (path && files.includes(path)) FocusPath(path);
          }}
          onPointerDownCapture={(e) => {
            const path = (e.target as HTMLElement)
              .closest("[data-focus-file]")
              ?.getAttribute("data-focus-file");
            if (path && files.includes(path)) FocusPath(path);
          }}
          className={
            (left ? "phone-left " : "") +
            (right ? "phone-right " : "") +
            (opening ? "opening" : "")
          }
        >
          {memory && <MemoryRoom key={vaultKey} vault={v} seed={memory} save={saveMemories} close={()=>showMemory(null)} open={path=>{showMemory(null);navigate(path)}}/>}
          {studying && <StudyRoom initialTutor={studying} key={vaultKey} scope={vaultKey} vault={v} path={activePath} close={()=>study(null)} openNote={path=>{study(null);navigate(path)}} edit={edit}/>}
          {!left && rails.landing("left")}
          {!right && rails.landing("right")}
          {phone && (left || right) && (
            <div
              className="phone-shade"
              onClick={() => {
                Left(false);
                Right(false);
              }}
            />
          )}
          {phone && (
            <Phone
              notes={() => {
                Right(false);
                Left(!left || side !== "Files");
                Side("Files");
                if (!left || side !== "Files") revealTool(":Files");
              }}
              search={() => {
                Right(false);
                find();
              }}
              create={() => dialog("New note")}
              graph={toggleGraph}
              more={commands}
              active={
                left
                  ? side === "Search"
                    ? "Search"
                    : "Notes"
                  : isChat(id) ? "AI chat" : graph
                    ? "Graph"
                    : undefined
              }
              openRight={() => {
                Right(true);
                Left(false);
              }}
            />
          )}
          <div
            className={
              "left workspace-split mod-left-split" +
              (left && !phone ? " expanded" : "")
            }
            style={{ width: left ? width : 44 }}
          >
            {(phone || !left) && (
              <div className="bar">
                <Btn name="Toggle left sidebar" icon={I.PanelLeft} on={() => Left(!left)} />
                {left && phone && rails.strip("left")}
              </div>
            )}
            {!phone && left && (
              <nav className="page-nav" aria-label="Workspace">
                <div className="vault-search">
                  <button
                    aria-label="Find or create a note"
                    onClick={() => dialog("Open note")}
                  >
                    <I.Search />
                    Search
                    <i />
                    <kbd>{/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} O</kbd>
                  </button>
                  <Btn name="Toggle left sidebar" icon={I.PanelLeft} on={() => Left(false)} />
                </div>
                <button aria-label="Write new note" onClick={() => dialog("New note")}>
                  <I.SquarePen />
                  New note
                </button>
                <button onClick={() => dialog("Import files")}>
                  <I.Upload /> Import files
                </button>
                {core.enabled("AI chat") && (
                  <button aria-label="AI chat" onClick={openChat}>
                    <I.Sparkles />
                    AI chat
                  </button>
                )}
                {core.enabled("Graph view") && (
                  <button
                    aria-label="Open graph view"
                    onClick={() => {
                      if (
                        tabs.includes(":graph") ||
                        rails.has(":graph") ||
                        dock.current?.has(":graph")
                      )
                        mainGraph();
                      else if (!graph) toggleGraph();
                      else
                        document
                          .querySelector<HTMLCanvasElement>('.graph[data-graph-type="global"] canvas')
                          ?.focus();
                    }}
                  >
                    <I.Network />
                    Graph view
                  </button>
                )}
                <button aria-label="Agent memory" onClick={()=>showMemory({})}><I.BrainCircuit/>Memory</button>
                <button aria-label="Study flashcards" onClick={()=>study("local")}><I.GraduationCap/>Study</button>
                <button
                  aria-label="Commands"
                  onClick={() => dialog("Commands")}
                >
                  <I.SquareTerminal />
                  Commands
                  <i />
                  <kbd>{/Mac/.test(navigator.platform) ? "⌘" : "Ctrl"} P</kbd>
                </button>
              </nav>
            )}
            <div className="leftbody">
              <div
                className="ribbon workspace-ribbon"
                style={{
                  display: prefs.hideRibbon && left ? "none" : undefined,
                }}
              >
                {(
                  [
                    [
                      "Open quick switcher",
                      I.FileSearch,
                      () => dialog("Open note"),
                    ],
                    ["Open graph view", I.GitFork, mainGraph],
                    [
                      "Create new canvas",
                      I.LayoutDashboard,
                      () => dialog("New canvas"),
                    ],
                    ["Open today’s daily note", I.CalendarDays, daily],
                    ["Insert template", I.Files, () => dialog("Templates")],
                    [
                      "Open command palette",
                      I.SquareTerminal,
                      () => dialog("Commands"),
                    ],
                    ["Create new base", I.Table2, () => dialog("New base")],
                  ] as const
                )
                  .filter(([n]) => core.enabled(n) && (phone || !left ||
                    !["Open quick switcher", "Open command palette"].includes(n) &&
                    (n !== "Open graph view" || !core.enabled("Graph view"))))
                  .map(([n, icon, f]) => (
                    <Btn key={n} name={n} icon={icon} on={f} />
                  ))}
                {!left && !phone && core.enabled("AI chat") && (
                  <Btn name="AI chat" icon={I.Sparkles} on={openChat} />
                )}
                {disk &&
                  (recording.active || core.enabled("Start audio recording")) &&
                  recording.button}
                <input
                  hidden
                  type="file"
                  aria-label="Attach a file to this note"
                  ref={fileInput}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f, id);
                    e.target.value = "";
                  }}
                />
                <i />
                {!left && (
                  <Btn
                    name="Settings"
                    icon={I.Settings}
                    on={() => dialog("Settings")}
                  />
                )}
              </div>
              {left && (
                <aside>
                  {!phone && (
                    <div className="bar pages-strip">{rails.strip("left")}</div>
                  )}
                  {rails.body("left", (k) => pane(k, "left"))}
                  {personal && (
                    // Saving is automatic; the status only shows when something needs attention.
                    <button className="notes-sync-status" onClick={openSync}
                      hidden={accountSync.message === "Synced" && !accountSync.conflicts.length && !accountSync.error}
                      title={accountSync.error || "Account sync"}>
                      {accountSync.message === "Synced" ? <I.CloudCheck/> : accountSync.message === "Offline" ? <I.CloudOff/> : <I.Cloud/>}
                      {accountSync.conflicts.length ? "Review conflict copies" : accountSync.message}
                    </button>
                  )}
                  <div className="vault row">
                    {phone ? (
                      vaultMenu
                    ) : (
                      <div className="workspace-name">{vaultMenu}</div>
                    )}
                    <i />
                    <Btn
                      name="Help"
                      icon={I.CircleHelp}
                      on={() => dialog("Help")}
                    />
                    {!phone && (
                      <Btn
                        name={
                          prefs.light ? "Use dark theme" : "Use light theme"
                        }
                        icon={prefs.light ? I.Moon : I.Sun}
                        on={() => pref("light", !prefs.light)}
                      />
                    )}
                    {
                      <Btn
                        name="Settings"
                        icon={I.Settings}
                        on={() => dialog("Settings")}
                      />
                    }
                  </div>
                </aside>
              )}
            </div>
            {left && (
              <div className="divider end" onPointerDown={(e) => resize(e, "left")} />
            )}
          </div>
          <div
            key={generation}
            className={
              "area workspace" + (second && horizontal ? " vertical" : "")
            }
            ref={area}
          >
            {!full && (
              <Dock
                key={vaultKey}
                scope={vaultKey}
                disabled={phone || full}
                valid={(k) =>
                  isChat(k)
                    ? core.enabled("AI chat")
                    : files.includes(k) || canRestore(k)
                }
                label={nameFor}
                controller={dock}
                render={pane}
                tools={(
                  active,
                  ks,
                  select,
                  restore,
                  open,
                  dismiss,
                  rightEdge,
                ) => (
                  <>
                    <Btn
                      icon={I.Plus}
                      name="Open file in pane"
                      on={() => {
                        dialog("Open note");
                        targetPane.current = open;
                      }}
                    />
                    <i />
                    <Drop
                      name="Pane tab menu"
                      items={[
                        ...ks.map(
                          (k, i) =>
                            [
                              nameFor(k),
                              () => select(k),
                              String(i + 1),
                            ] as Action,
                        ),
                        ["Return to main pane", restore],
                        ["Close tab", dismiss],
                      ]}
                    >
                      <I.ChevronDown />
                    </Drop>
                    {rightEdge && !right && !graph && !second && (
                      <Btn
                        icon={I.PanelRight}
                        name="Toggle right sidebar"
                        on={() => Right(true)}
                      />
                    )}
                  </>
                )}
                onDismiss={(k) => {
                  if (isTool(k)) rails.restore(k);
                }}
                onMoveIn={intoMain}
                onMoveOut={detach}
              >
                <div className="group note workspace-leaf" data-focus-file={id}>
                  <div className="bar">
                    <div
                      className="tabs"
                      role="tablist"
                      aria-label="Open files"
                      onWheel={(e) => {
                        if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
                      }}
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.types.some((t) =>
                            t.startsWith("application/x-slate-"),
                          )
                        ) {
                          e.preventDefault();
                          const b = e.currentTarget.getBoundingClientRect();
                          e.currentTarget.scrollLeft +=
                            e.clientX < b.left + 24
                              ? -18
                              : e.clientX > b.right - 24
                                ? 18
                                : 0;
                        }
                      }}
                      onDrop={(e) => {
                        const k =
                          e.dataTransfer.getData("application/x-slate-panel") ||
                          e.dataTransfer.getData("application/x-slate-path");
                        if (k === ":graph") mainGraph();
                        else if (files.includes(k)) navigate(k, true);
                      }}
                    >
                      {tabs.map((k) => (
                        <Context.Root key={k}>
                          <Context.Trigger asChild>
                            <div
                              title={virtual(k) ? nameFor(k) : k}
                              data-key={k}
                              data-pinned={pinned.includes(k)}
                              role="tab"
                              aria-label={nameFor(k)}
                              aria-selected={id === k}
                              tabIndex={id === k ? 0 : -1}
                              onKeyDown={(e) => {
                                if (e.target !== e.currentTarget) return;
                                const i = tabs.indexOf(k),
                                  dest: Record<string, number> = {
                                    ArrowRight: (i + 1) % tabs.length,
                                    ArrowLeft:
                                      (i + tabs.length - 1) % tabs.length,
                                    Home: 0,
                                    End: tabs.length - 1,
                                  };
                                if (
                                  e.shiftKey &&
                                  (e.key === "ArrowLeft" ||
                                    e.key === "ArrowRight")
                                ) {
                                  e.preventDefault();
                                  const copy = tabs.slice();
                                  copy.splice(i, 1);
                                  copy.splice(dest[e.key], 0, k);
                                  Tabs(copy);
                                  requestAnimationFrame(() =>
                                    document
                                      .querySelector<HTMLElement>(
                                        ".tabs .current",
                                      )
                                      ?.scrollIntoView({ inline: "nearest" }),
                                  );
                                  return;
                                }
                                if (e.key in dest) {
                                  e.preventDefault();
                                  navigate(tabs[dest[e.key]]);
                                  requestAnimationFrame(() =>
                                    document
                                      .querySelector<HTMLElement>(
                                        ".tabs .current",
                                      )
                                      ?.focus(),
                                  );
                                }
                                if (e.key === "Delete") close(k);
                                if (e.key === "Enter") navigate(k);
                              }}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData(
                                  "application/x-slate-tab",
                                  k,
                                );
                                if (!virtual(k))
                                  e.dataTransfer.setData(
                                    "application/x-slate-path",
                                    k,
                                  );
                              }}
                              onDragOver={(e) => {
                                if (
                                  e.dataTransfer.types.includes(
                                    "application/x-slate-tab",
                                  )
                                ) {
                                  e.preventDefault();
                                  const b =
                                    e.currentTarget.getBoundingClientRect();
                                  e.currentTarget.dataset.insert =
                                    e.clientX < b.left + b.width / 2
                                      ? "before"
                                      : "after";
                                }
                              }}
                              onDragLeave={(e) =>
                                delete e.currentTarget.dataset.insert
                              }
                              onDragEnd={() =>
                                document
                                  .querySelectorAll<HTMLElement>(
                                    ".tabs [data-insert]",
                                  )
                                  .forEach((el) => delete el.dataset.insert)
                              }
                              onDrop={(e) => {
                                const src = e.dataTransfer.getData(
                                  "application/x-slate-tab",
                                );
                                const b =
                                  e.currentTarget.getBoundingClientRect();
                                const after = e.clientX > b.left + b.width / 2;
                                delete e.currentTarget.dataset.insert;
                                if (!tabs.includes(src) || src === k) return;
                                e.preventDefault();
                                e.stopPropagation();
                                const t = tabs.filter((x) => x !== src);
                                t.splice(
                                  t.indexOf(k) + (after ? 1 : 0),
                                  0,
                                  src,
                                );
                                Tabs(t);
                              }}
                              className={"tab " + (id === k ? "current" : "")}
                              onClick={() => navigate(k)}
                              {...middleClose(() => close(k))}
                            >
                              {pinned.includes(k) ? (
                                <I.Pin />
                              ) : isChat(k) ? (
                                <I.Sparkles />
                              ) : k === ":graph" ? (
                                <I.GitFork className="rotate" />
                              ) : k.endsWith(".canvas") ? (
                                <I.LayoutDashboard />
                              ) : k.endsWith(".base") ? (
                                <I.Table2 />
                              ) : !virtual(k) ? (
                                <I.FileText />
                              ) : null}
                              <span>{nameFor(k)}</span>
                              <i />
                              <button
                                aria-label="Close tab"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  close(k);
                                }}
                              >
                                <I.X />
                              </button>
                            </div>
                          </Context.Trigger>
                          <Context.Portal>
                            <Context.Content className="menu">
                              {tabActions(k).map(([label, fn]) => (
                                <Context.Item
                                  key={label}
                                  onSelect={() => setTimeout(fn, 0)}
                                >
                                  {label}
                                </Context.Item>
                              ))}
                            </Context.Content>
                          </Context.Portal>
                        </Context.Root>
                      ))}
                    </div>
                    <Btn name="New tab" icon={I.Plus} on={newTab} />
                    <i />
                    <Drop
                      name="List tabs"
                      items={tabs.map((k, i) => [
                        virtual(k) ? nameFor(k) + " · " + (i + 1) : k,
                        () => navigate(k),
                      ])}
                    >
                      <I.ChevronDown />
                    </Drop>
                    {!graph && !second && !right && (
                      <Btn
                        icon={I.PanelRight}
                        name="Toggle right sidebar"
                        on={() => Right(true)}
                      />
                    )}
                  </div>
                  <div className="tools row view-header">
                    <Btn
                      name="Navigate back"
                      disabled={!past.length}
                      icon={I.ArrowLeft}
                      on={() => {
                        const k = past
                          .filter((k) => files.includes(k) || canRestore(k))
                          .at(-1);
                        if (k) {
                          Past(past.slice(0, past.lastIndexOf(k)));
                          Future([...future, id]);
                          navigate(k, false, false);
                        }
                      }}
                    />
                    <Btn
                      name="Navigate forward"
                      disabled={!future.length}
                      icon={I.ArrowRight}
                      on={() => {
                        const k = future.at(-1);
                        if (k && (files.includes(k) || canRestore(k))) {
                          Future(future.slice(0, -1));
                          Past([...past, id]);
                          navigate(k, false, false);
                        }
                      }}
                    />
                    <i />
                    <div className="crumb">
                      {folder(id) && (
                        <>
                          {folder(id).slice(0, -1)}
                          <em>
                            <I.ChevronRight />
                          </em>
                        </>
                      )}
                      <span>{nameFor(id) || "New tab"}</span>
                    </div>
                    <i />
                    {md && core.enabled("Graph view") && (
                      <Btn
                        name="Toggle floating local graph"
                        icon={I.Orbit}
                        active={!!prefs.floatingGraph || previewRoot === id}
                        on={() => {
                          FixedRoot("");
                          pref("floatingGraph", !(prefs.floatingGraph || previewRoot === id));
                          showPreview("");
                        }}
                      />
                    )}
                    {phone && core.enabled("AI chat") && (
                      <Btn name="AI chat" icon={I.Sparkles} on={openChat} />
                    )}
                    {!phone && md && (
                      <Btn
                        name={
                          stars.includes(id)
                            ? "Remove from favorites"
                            : "Add to favorites"
                        }
                        icon={I.Star}
                        active={stars.includes(id)}
                        on={() => bookmark(id)}
                      />
                    )}
                    {md && (
                      <Btn
                        name={mode === "Read" ? "Editing view" : "Reading view"}
                        icon={mode === "Read" ? I.PencilLine : I.BookOpen}
                        on={(e) => {
                          if (e.ctrlKey || e.metaKey) {
                            G(false);
                            Full(false);
                            Horizontal(false);
                            Second(id);
                            SecondMode(mode === "Read" ? "Live" : "Read");
                          } else toggleMode();
                        }}
                      />
                    )}
                    <Drop
                      name="More options"
                      items={[
                        ...views.filter(([name]) => core.enabled(name)),
                        ...importActions,
                        ...(disk && md ? [["Insert attachment", () => fileInput.current?.click()] as Action] : []),
                        ...(id && !virtual(id)
                          ? fileActions(id).filter(([name]) =>
                              core.enabled(name),
                            )
                          : []),
                        [
                          "Print or save as PDF",
                          commands.find((x) => x[0].startsWith("Print"))![1],
                        ],
                      ]}
                    >
                      <I.Ellipsis />
                    </Drop>
                  </div>
                  {virtual(id) && !isBlank(id) ? (
                    pane(id, "main")
                  ) : !id || isBlank(id) ? (
                    <div className="empty studio-empty notes-start"
                      onDragOver={e=>{if(e.dataTransfer.types.includes("Files"))e.preventDefault()}}
                      onDrop={e=>{if(e.dataTransfer.files.length){e.preventDefault();importDropped([...e.dataTransfer.files])}}}>
                      <SlateMark />
                      <h2>{!files.length && disk ? name : "New tab"}</h2>
                      {hosted && !files.length && (
                        <p>
                          {personal
                            ? "Notes save here first and sync when you’re online."
                            : "Notes stay on this device until you sync or export them."}
                        </p>
                      )}
                      <button onClick={() => dialog("New note")}>
                        <I.FilePlus2 />
                        Create new note
                      </button>
                      <button onClick={() => dialog("Import files")}>
                        <I.Upload />
                        Import files
                      </button>
                      {!!files.length && <button onClick={() => dialog("Open note")}>
                        <I.Search />
                        Go to file
                      </button>}
                      {!!files.length && <button onClick={mainGraph}>
                        <I.Network />
                        Open graph view
                      </button>}
                      {!cloudAccount && (!!desktop || !!(window as any).showDirectoryPicker) && (
                        <button onClick={() => openVault(false)}>
                          <I.FolderOpen />
                          Open folder as vault
                        </button>
                      )}
                      {vaultChoices.map(([label, choose]) =>
                        <button key={label} onClick={() => choose()}>
                          {label === "My notes" ? <I.Cloud/> : <I.HardDrive/>}
                          {label}
                        </button>
                      )}
                      {sync.available && !personal && (
                        <button onClick={openSync}>
                          <I.Cloud />
                          {syncLabel}
                        </button>
                      )}
                    </div>
                  ) : attachments.includes(id) ? (
                    <Attachment
                      path={id}
                      key={id}
                      page={pdfPage?.path === id ? pdfPage.page : 1}
                    />
                  ) : md ? (
                    <div
                      className="scroll view-content"
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.files.length ||
                          e.dataTransfer.types.includes("Files")
                        )
                          e.preventDefault();
                      }}
                      onDropCapture={(e) => {
                        const f = e.dataTransfer.files[0];
                        if (f) {
                          e.preventDefault();
                          e.stopPropagation();
                          if(e.dataTransfer.files.length>1 || /\.(md|txt|markdown|canvas|base|zip)$/i.test(f.name))
                            importDropped([...e.dataTransfer.files]);
                          else void upload(f, id);
                        }
                      }}
                      ref={scroll}
                      onScroll={(e) =>
                        positions.current.set(id, e.currentTarget.scrollTop)
                      }
                    >
                      <article
                        style={{
                          maxWidth: prefs.limit
                            ? "calc(var(--file-line-width) + 64px)"
                            : "none",
                        }}
                      >
                        {prefs.inline && (
                          <h1
                            className="inline-title"
                            key={"heading:" + id}
                            contentEditable
                            suppressContentEditableWarning
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.currentTarget.blur();
                                editor.current?.focus();
                              }
                              if (e.key === "Escape") {
                                e.currentTarget.textContent = title(id);
                                e.currentTarget.blur();
                              }
                            }}
                            onBlur={(e) => {
                              const n = e.currentTarget.innerText.trim();
                              e.currentTarget.innerText = title(id);
                              if (n && n !== title(id))
                                void rename(id, folder(id) + n);
                            }}
                          >
                            {title(id)}
                          </h1>
                        )}
                        {prefs.inline && !phone && md && mode !== "Source" && (
                          <NoteInfo
                            minutes={Math.max(
                              1,
                              Math.ceil(s.trim().split(/\s+/).length / 225),
                            )}
                            links={backlinks.length}
                            onLinks={showLinks}
                            starred={stars.includes(id)}
                            onStar={() => bookmark(id)}
                          />
                        )}
                        <Editor
                          {...editingPrefs}
                          generation={generation}
                          {...{ commands, slash: !!prefs.slash }}
                          path={id}
                          key={id}
                          {...{ s, v, mode, go, editor }}
                          save={(t) => edit(id, t)}
                        />
                      </article>
                    </div>
                  ) : /\.canvas$/i.test(id) ? (
                    <Board
                      createNote={createCanvasNote}
                      attachments={attachments}
                      key={id}
                      {...{ s, v, edit }}
                      open={navigate}
                      save={(t) => edit(id, t)}
                    />
                  ) : (
                    <Base
                      created={created}
                      modified={modified}
                      path={id}
                      createNote={(key: string, body: string) =>
                        add(key, body, true)
                      }
                      attachments={attachments}
                      key={id}
                      {...{ s, v, edit }}
                      open={navigate}
                      save={(t) => edit(id, t)}
                    />
                  )}
                  {md &&
                    core.enabled("Graph view") &&
                    (prefs.floatingGraph || previewRoot === id) && (
                      <MiniGraph
                        pinned={files.includes(fixedRoot)}
                        pin={localPin[1]}
                        dismiss={() => {
                          FixedRoot("");
                          pref("floatingGraph", false);
                          showPreview("");
                        }}
                      >
                        <Graph local mini pinAction={localPin} instanceId="linked" vaultKey={vaultKey}
                          v={v} id={files.includes(fixedRoot) ? fixedRoot : id}
                          attachments={attachments} created={created} follow={go}
                          fileActions={fileActions} open={(key) => navigate(key)} />
                      </MiniGraph>
                    )}
                </div>
              </Dock>
            )}
            {other}
            {graphTab}
          </div>
          {!locked &&
            core.enabled("AI chat") &&
            book.ready &&
            [...book.hosts].map(([chatKey, chatHost]) => {
              const closeChat = () => {
                    if (tabs.includes(chatKey)) close(chatKey);
                    else if (rails.has(chatKey)) {
                      if (
                        chatKey === ":AI chat" &&
                        chatHost.closest(".right") &&
                        !rails
                          .groups("right")
                          .some((g) =>
                            g.tabs.some((t) => isChat(t) && t !== chatKey),
                          )
                      )
                        Right(false);
                      else rails.remove(chatKey);
                    } else dock.current?.remove(chatKey);
              };
              return createPortal(
<Chat
                  cloudSync={cloudAi && personal ? accountSync.syncNow : undefined}
                  openSource={path=>navigate(path,true,true,true)}
                  onMemory={showMemory}
                  onStudy={()=>study(chatKey)}
                  key={
                    vaultKey +
                    ":" +
                    generation +
                    ":" +
                    chatKey +
                    ":" +
                    (book.resets.get(chatKey) || 0)
                  }
                  bots={bots}
                  vault={v}
                  book={book}
                  threadId={chatKey}
                  selectChat={(key) => showChat(key, chatKey)}
                  forgetChat={forgetChat}
                  note={/\.md$/i.test(activePath) ? activePath : ""}
                  content={v[activePath] || ""}
                  applyEdit={(path, before, after) => {
                    if (
                      blocking.current || locked || pending || importing ||
                      path in conflicts || !/\.md$/i.test(path) ||
                      !Object.hasOwn(v, path) || v[path] !== before
                    ) return false;
                    edit(path, after);
                    return true;
                  }}
                  explore={(root, allowed, color) => {
                    const paths = neighbourhood(v, root, allowed);
                    traceLinks(root, paths, true, color);
                    return paths;
                  }}
                  replay={traceLinks}
                  connect={linkNotes}
                  close={closeChat}
                  move={
                    !phone && (
                      <Drop
                        name="Move AI chat"
                        items={[
                          [
                            "New AI chat tab",
                            () => {
                              const next = newChatId();
                              const selected = book.threads.get(chatKey)?.botId;
                              if (selected) book.assign(next, selected);
                              showChat(next, undefined, true);
                            },
                          ],
                          [
                            "Open in main tabs",
                            () => {
                              rails.remove(chatKey);
                              dock.current?.remove(chatKey);
                              navigate(chatKey, true, true, true);
                            },
                          ],
                          ...(["left", "right"] as const).map(
                            (c) =>
                              [
                                "Move to " + c + " sidebar",
                                () => {
                                  if (tabs.includes(chatKey))
                                    detach(chatKey, "-tab");
                                  dock.current?.remove(chatKey);
                                  rails.place(chatKey, c);
                                },
                              ] as Action,
                          ),
                        ]}
                      >
                        <I.PanelsTopLeft />
                      </Drop>
                    )
                  }
                />,
                chatHost,
                chatKey,
              );
            })}
          {right && (
            <aside className="right" style={{ width: rightWidth }}>
              <div
                className="divider"
                onPointerDown={(e) => resize(e, "right")}
              />
              <div className="bar">
                {rails.strip("right")}
                <Btn
                  name="Toggle right sidebar"
                  icon={I.PanelRight}
                  on={() => Right(false)}
                />
              </div>
              {rails.body("right", (k) => pane(k, "right"))}
            </aside>
          )}
          {md && (
            <footer>
              {busy > 0 ? "Saving…" : ""}
              <button
                onClick={() => {
                  Info("Backlinks");
                  if (right) Right(false);
                  else revealTool(":Backlinks");
                }}
              >
                {backlinks.length} backlinks
              </button>
              <Drop
                name="Editing mode"
                items={[...views.slice(0, 3), ...bindingActions]}
              >
                {mode === "Read" ? (
                  <I.BookOpen />
                ) : mode === "Source" ? (
                  <I.Code />
                ) : (
                  <I.Pencil />
                )}
              </Drop>
              {core.enabled("Word count") && (
                <>
                  {s.trim() ? s.trim().split(/\s+/).length : 0} words
                  <span>{s.length} characters</span>
                </>
              )}
            </footer>
          )}
          {external && !locked && !pending && !changed.length && (
            <div className="error notice">
              <span>Changed outside Fillament · {external}</span>
              <button onClick={() => openVault(true)}>Reload vault</button>
              <button
                aria-label="Dismiss external changes"
                onClick={() => External("")}
              >
                <I.X />
              </button>
            </div>
          )}
          {pending && !locked && (
            <button
              className="error"
              style={{ bottom: changed.length ? 160 : 52 }}
              onClick={() => dialog("Recovery")}
            >
              Review interrupted file move
            </button>
          )}
          {!!changed.length && (
            <div role="alert" className="error conflict">
              <span>
                {Object.values(conflicts)[0]} · Unsaved changes (
                {changed.length})
              </span>
              <button onClick={download}>Export ZIP</button>
              {disk ? (
                <button onClick={() => openVault(true)}>
                  Reload from disk
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Discard local edits and reload the other version?",
                      )
                    ) {
                      window.onbeforeunload = null;
                      location.reload();
                    }
                  }}
                >
                  Reload
                </button>
              )}
            </div>
          )}
          {error && (
            <div className="error notice">
              {error}
              <button onClick={download}>Export ZIP</button>
              <button onClick={() => Err("")}>
                <I.X />
              </button>
            </div>
          )}
        </main>
        {sync.dialog}
        <Dialog.Root
          open={!!modal}
          onOpenChange={(b) => {
            if (!b && !(modal==="Import files" && blocking.current)) M("");
          }}
        >
          {modal && (
            <Dialog.Portal>
              <Dialog.Overlay className="shade" />
              <Dialog.Content
                aria-describedby={undefined}
                className={"dialog " + modal + (isPrompt ? " prompt" : "")}
              >
                <Dialog.Title hidden={isPrompt}>{modal}</Dialog.Title>
                {!isPrompt && (
                  <Dialog.Close className="close">
                    <I.X />
                  </Dialog.Close>
                )}
                {modal === "Account sync" ? (
                  <section className="notes-import notes-sync">
                    <strong role="status">{accountSync.message}</strong>
                    {!!accountSync.last && <p>Last checked {new Date(accountSync.last).toLocaleString()}</p>}
                    {accountSync.error && <p role="alert">{accountSync.error}</p>}
                    {!!accountSync.conflicts.length && <>
                      <p>Both edits were kept. Review these copies before deleting anything.</p>
                      <ul>{accountSync.conflicts.map(k => <li key={k}>{k}</li>)}</ul>
                      <button onClick={accountSync.dismiss}>Dismiss</button>
                    </>}
                    <p>Changes save to your account automatically when you’re online.</p>
                    <button onClick={accountSync.retry}><I.RefreshCw/> Try again now</button>
                  </section>
                ) : modal === "Import files" ? (
                  <ImportNotes files={files} folders={folders} incoming={dropped} name={name}
                    commit={importPlan} />
                ) : modal === "Open tabs" ? (
                  <div className="tab-picker">
                    <input
                      placeholder="Find an open tab"
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                    />
                    {tabs
                      .filter((k) =>
                        tabLabel(k).toLowerCase().includes(q.toLowerCase()),
                      )
                      .map((k) => (
                        <div
                          key={k}
                          className="row"
                          {...middleClose(() => close(k))}
                        >
                          <button
                            className={k === id ? "active" : ""}
                            onClick={() => navigate(k)}
                          >
                            <span>{tabLabel(k)}</span>
                          </button>
                          <Btn
                            name="Close tab"
                            icon={I.X}
                            on={() => close(k)}
                          />
                        </div>
                      ))}
                    <button onClick={newTab}>
                      <I.Plus />
                      New tab
                    </button>
                  </div>
                ) : modal === "Install app" ? (
                  <>
                    <p>
                      Open Fillament in your browser. In Safari choose Share →
                      Add to Home Screen. In Chrome or Edge use the browser menu
                      and choose Install app or Add to Home screen.
                    </p>
                    <p>
                      {cloudAccount ? "Sign in to open My notes on another device." : "Device notes are local to this browser profile. Use encrypted sync to connect another installation."}
                    </p>
                  </>
                ) : modal === "Core plugins" ? (
                  core.panel
                ) : modal === "Web viewer" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      desktop
                        .openWeb(q)
                        .then(() => M(""))
                        .catch((e: Error) => {
                          M("");
                          Err(e.message);
                        });
                    }}
                  >
                    <input
                      autoFocus
                      type="url"
                      required
                      pattern="https://.*"
                      aria-label="Web address"
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                    />
                    <p>
                      The page opens in a separate temporary window. Use Copy
                      Markdown link to paste its address into a note.
                    </p>
                    <button className="primary">Open page</button>
                  </form>
                ) : modal === "Hotkeys" ? (
                  hotkeys.panel
                ) : modal === "Settings" ? (
                  <Settings
                    pages={{
                      "Command palette": (
                        <CommandPins
                          names={[...new Set(commands.map(([n]) => n))]}
                          pinned={pinnedCommands}
                          save={(names) => pref("pinnedCommands", names)}
                        />
                      ),
                      "Quick switcher": (
                        <>
                          <label>
                            Show existing files only
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.showExistingOnly}
                              onCheckedChange={(b) =>
                                pref("showExistingOnly", b)
                              }
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Show attachments
                            <Switch.Root
                              className="switch"
                              checked={prefs.showAttachments !== false}
                              onCheckedChange={(b) =>
                                pref("showAttachments", b)
                              }
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                        </>
                      ),
                      "AI companion": core.enabled("AI chat") ? (
                        <BlobSettings />
                      ) : null,
                      Appearance: (
                        <>
                          <label>
                            Light theme
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.light}
                              onCheckedChange={(b) => pref("light", b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <div className="accent-row">
                            <span>Accent color</span>
                            <AccentPicker
                              value={prefs.accent}
                              onChange={(v) => pref("accent", v)}
                            />
                          </div>
                          <label>
                            Font size · {prefs.font}px
                            <input
                              type="range"
                              min={12}
                              max={28}
                              value={prefs.font}
                              onChange={(e) => pref("font", +e.target.value)}
                            />
                          </label>
                          <label>
                            Show inline title
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.inline}
                              onCheckedChange={(b) => pref("inline", b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Show ribbon
                            <Switch.Root
                              className="switch"
                              checked={!prefs.hideRibbon}
                              onCheckedChange={(b) => pref("hideRibbon", !b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          {themes.controls}
                        </>
                      ),
                      "Files & links": (
                        <>
                          {[...folderVault, ...vaultChoices, ...importActions].map(([label, go]) => (
                            <button key={label} onClick={() => go()}>
                              {label}
                            </button>
                          ))}
                          <button onClick={download}>
                            Export notes, canvases and bases as ZIP
                          </button>
                          {!!disk && <button onClick={exportMedia}>Export notes and attachments as ZIP</button>}
                          {earlier.map((store, i) => (
                            <button key={store} onClick={() => exportEarlier(store, i + 1)}>
                              Export earlier browser notes {earlier.length > 1 ? i + 1 : ""} as ZIP
                            </button>
                          ))}
                        </>
                      ),
                      "Daily notes": (
                        <>
                          <label>
                            New file location
                            <input
                              aria-label="Daily notes folder"
                              value={prefs.dailyFolder ?? "Daily"}
                              onChange={(e) =>
                                pref("dailyFolder", e.target.value)
                              }
                            />
                          </label>
                          <label>
                            Date format
                            <input
                              aria-label="Daily date format"
                              value={prefs.dailyFormat ?? "YYYY-MM-DD"}
                              onChange={(e) =>
                                pref("dailyFormat", e.target.value)
                              }
                            />
                          </label>
                          <p>
                            Preview ·{" "}
                            {dateString(
                              prefs.dailyFormat || "YYYY-MM-DD",
                              new Date(),
                            )}
                            .md
                          </p>
                          <label>
                            Template
                            <Select
                              aria-label="Daily notes template"
                              value={prefs.dailyTemplate || ""}
                              onValueChange={(value) =>
                                pref("dailyTemplate", value)
                              }
                            >
                              <option value="">None</option>
                              {keys
                                .filter((k) => /\.md$/i.test(k))
                                .map((k) => (
                                  <option key={k}>{k}</option>
                                ))}
                            </Select>
                          </label>
                        </>
                      ),
                      Templates: (
                        <label>
                          Template folder
                          <input
                            value={prefs.templateFolder ?? "Templates"}
                            onChange={(e) =>
                              pref("templateFolder", e.target.value)
                            }
                          />
                        </label>
                      ),
                      "Unique note creator": (
                        <>
                          <label>
                            Unique note folder
                            <input
                              value={prefs.uniqueFolder ?? ""}
                              onChange={(e) =>
                                pref("uniqueFolder", e.target.value)
                              }
                            />
                          </label>
                          <label>
                            Unique note template
                            <Select
                              aria-label="Unique note template"
                              value={prefs.uniqueTemplate || ""}
                              onValueChange={(value) =>
                                pref("uniqueTemplate", value)
                              }
                            >
                              <option value="">None</option>
                              {keys
                                .filter((k) => /\.md$/i.test(k))
                                .map((k) => (
                                  <option key={k}>{k}</option>
                                ))}
                            </Select>
                          </label>
                        </>
                      ),
                      Editor: (
                        <>
                          <label>
                            Default editing mode
                            <Select
                              aria-label="Default editing mode"
                              value={prefs.defaultMode || "Live"}
                              onValueChange={(value) => {
                                pref("defaultMode", value);
                                Mode(value);
                                ClosedMode(value);
                              }}
                            >
                              <option value="Live">Live preview</option>
                              <option value="Source">Source mode</option>
                              <option value="Read">Reading view</option>
                            </Select>
                          </label>
                          <label>
                            Readable line length
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.limit}
                              onCheckedChange={(b) => pref("limit", b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Properties in live preview
                            <Select
                              aria-label="Properties in live preview"
                              value={prefs.propertiesMode}
                              onValueChange={(value) =>
                                pref("propertiesMode", value)
                              }
                            >
                              <option value="visible">Visible</option>
                              <option value="hidden">Hidden</option>
                              <option value="source">Source</option>
                            </Select>
                          </label>
                          <label>
                            Show line numbers
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.lineNumbers}
                              onCheckedChange={(value) =>
                                pref("lineNumbers", value)
                              }
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Auto-pair brackets and formatting
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.pairs}
                              onCheckedChange={(value) => pref("pairs", value)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Slash commands
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.slash}
                              onCheckedChange={(b) => pref("slash", b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <label>
                            Editor keybindings
                            <Select
                              aria-label="Editor keybindings"
                              value={prefs.keybindings}
                              onValueChange={(value) =>
                                pref("keybindings", value)
                              }
                            >
                              <option value="standard">Standard</option>
                              <option value="vim">Vim</option>
                              <option value="helix">Helix</option>
                            </Select>
                          </label>
                          {prefs.keybindings !== "standard" && (
                            <p className="binding-tip">
                              {prefs.keybindings === "helix"
                                ? "Select with w or x, then press d to delete or c to change. Press % then s to select matches."
                                : "Use hjkl to move, v to select, dd to delete a line and u to undo."}{" "}
                              Press i to insert and Esc to return to Normal
                              mode.
                            </p>
                          )}
                        </>
                      ),
                      Account: accountId && (
                        <>
                        <AccountPanel
                          disabled={
                            !!(
                              busy ||
                              locked ||
                              changed.length ||
                              recording.active ||
                              importing ||
                              pending
                            )
                          }
                        />
                        {personal && (
                          <section className="notes-import notes-sync">
                            <p>Your notes are stored in your Fillament workspace on AWS, encrypted in transit and at rest, and indexed for search by meaning. This is the only copy. {keys.length} {keys.length === 1 ? "document" : "documents"} · {attachments.length} {attachments.length === 1 ? "attachment" : "attachments"}.</p>
                            <button onClick={exportMedia}><I.Download/> Export notes and attachments</button>
                            <OfflineAccess />
                            <AgentAccess />
                          </section>
                        )}
                        </>
                      ),
                      "Usage & limits": cloudAccount && <UsageMeters />,
                      Hotkeys: hotkeys.panel,
                      "Core plugins": core.panel,
                      Sync: sync.available && !personal && (
                        <button onClick={openSync}>
                          <I.CloudCog />
                          {syncLabel}
                        </button>
                      ),
                      "File recovery": (
                        <>
                          <label>
                            Save local recovery snapshots
                            <Switch.Root
                              className="switch"
                              checked={!!prefs.recovery}
                              onCheckedChange={(b) => pref("recovery", b)}
                            >
                              <Switch.Thumb />
                            </Switch.Root>
                          </label>
                          <button onClick={() => dialog("Recovery")}>
                            View snapshots
                          </button>
                        </>
                      ),
                    }}
                  />
                ) : modal === "Help" ? (
                  <>
                    <p>
                      Create a note or import files into your current workspace.
                      Open a folder to edit files directly on your computer.
                      Export a ZIP to keep a separate backup.
                    </p>
                    <p>
                      Ctrl P opens commands. Ctrl O finds notes. Ctrl E switches
                      to reading view. Ctrl G toggles the graph. F2 renames a
                      file.
                    </p>
                    <p>
                      Type [[ to link a note. Click its link to follow it.
                      Right-click a file for more actions. Double-click the
                      graph tab to expand it.
                    </p>
                    <button onClick={() => dialog("Commands")}>
                      Browse commands
                    </button>
                  </>
                ) : modal === "Slides" ? (
                  <>
                    <div
                      className="reading"
                      dangerouslySetInnerHTML={{
                        __html: preview(slides[slide] || "", v),
                      }}
                    />
                    <div className="row">
                      <button onClick={() => Slide(Math.max(0, slide - 1))}>
                        <I.ArrowLeft />
                      </button>
                      {slide + 1} / {slides.length}
                      <button
                        onClick={() =>
                          Slide(Math.min(slides.length - 1, slide + 1))
                        }
                      >
                        <I.ArrowRight />
                      </button>
                    </div>
                  </>
                ) : modal === "Recovery" ? (
                  <Recovery
                    vault={vaultKey}
                    id={id}
                    ack={() => Pending(false)}
                    restore={(path, text) => {
                      let k = path,
                        i = 1;
                      while (k in v) {
                        k = path.replace(
                          /(\.[^.]+)$/,
                          " recovered " + i++ + "$1",
                        );
                      }
                      add(k, text, true);
                    }}
                  />
                ) : modal.startsWith("New") ||
                  modal === "Extract selection" ||
                  modal === "Rename folder" ||
                  modal === "Rename or move" ||
                  modal === "Save workspace" ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const n = q.trim();
                      if (!valid(n)) return;
                      if (modal === "Extract selection") {
                        compose(n);
                        return;
                      }
                      if (modal === "Rename folder") {
                        M("");
                        void moveFolder(target, n);
                        return;
                      }
                      if (modal === "Rename or move") {
                        M("");
                        void rename(target, n);
                        return;
                      }
                      if (modal === "Save workspace") {
                        const next = {
                          ...workspace,
                          [n]: {
                            left,
                            right,
                            side,
                            info,
                            width,
                            split,
                            horizontal,
                            secondMode,
                            rightWidth,
                            pinned,
                            graph,
                            mode,
                            second,
                            tabs,
                            id,
                          },
                        };
                        Workspace(next);
                        put(disk ? "layouts:" + vaultKey : "layouts", next);
                        M("");
                        return;
                      }
                      if (modal === "New folder") {
                        makeFolder(n);
                        M("");
                      } else if (modal === "New canvas")
                        add(
                          n.replace(/\.canvas$/i, "") + ".canvas",
                          '{"nodes":[],"edges":[]}',
                          true,
                        );
                      else if (modal === "New base")
                        add(
                          n.replace(/\.base$/i, "") + ".base",
                          "views:\n  - type: table\n    name: Table\n",
                          true,
                        );
                      else add(n, "", true);
                    }}
                  >
                    <input
                      autoFocus
                      placeholder="Name or folder/name"
                      required
                      value={q}
                      onChange={(e) => Q(e.target.value)}
                    />
                    <button className="primary">
                      {modal.startsWith("New") ? "Create" : "Save"}
                    </button>
                  </form>
                ) : (
                  <Prompt
                    key={modal}
                    mode={modal}
                    query={q}
                    setQuery={Q}
                    items={picks}
                    pinned={pinnedCommands}
                    shortcut={hotkeys.shortcut}
                    close={() => M("")}
                    create={(name, tab) => add(name, "", tab)}
                  />
                )}
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </Dialog.Root>
      </Tooltip.Provider>
    </BlobContext.Provider>
  );
}
watchSession();
createRoot(document.getElementById("root")!).render(<App />);
