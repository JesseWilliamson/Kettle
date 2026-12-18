import {disconnectBot} from "./Computer"
import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { DropdownMenu } from "radix-ui";
import {
  Check,
  ChevronDown,
  Folder,
  Hash,
  Plus,
  X,
  Pencil,
  Trash2,
} from "lucide-react";
import { scoped } from "../account";
import { props, type Vault } from "../vault";
import { companionName, Icon, readLook, nextLook } from "./Bot";
import { Button } from "./button";
import "./bots.css";

type Look = ReturnType<typeof readLook>;
export type Profile = {
  id: string;
  name: string;
  look?: Look;
  folders: string[];
  tags: string[];
  revision: string;
};
const base: Profile = {
  id: "default",
  name: "",
  folders: [],
  tags: [],
  revision: "",
};
const clean = (s: string) =>
  s
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\/|\/$/g, "")
    .normalize("NFC");
const fold = (s: string) => clean(s).toLowerCase();
const matches = (path: string, rule: string) =>
  path === rule || path.startsWith(rule + "/");
function tagsOf(text: string) {
  const front = props(text);
  const tags = new Set<string>();
  for (const [key, value] of Object.entries(front)) {
    if (!/^tags?$/i.test(key)) continue;
    for (const t of [value]
      .flat()
      .flatMap((v) => String(v ?? "").split(/[\s,]+/)))
      if (t) tags.add(t.replace(/^#/, ""));
  }
  // Conservative matching also protects inline tags in quoted or embedded text.
  for (const m of text.matchAll(
    /(?:^|[^\p{L}\p{M}\d_])#([\p{L}\p{M}\d_/-]+)/gu,
  ))
    tags.add(m[1]);
  return tags;
}
export function permitted(bot: Profile | undefined, key: string, text: string) {
  if (!bot || !key || typeof text !== "string") return false;
  if (bot.folders.some((f) => matches(fold(key), fold(f)))) return false;
  if (bot.tags.length)
    for (const tag of tagsOf(text))
      if (bot.tags.some((t) => matches(fold(tag), fold(t)))) return false;
  return true;
}
function parse(raw: string | null): Profile[] {
  if (raw === null) return [base];
  try {
    const list = JSON.parse(raw);
    if (
      Array.isArray(list) &&
      list[0]?.id === "default" &&
      list.every(
        (p) =>
          typeof p.id === "string" &&
          typeof p.revision === "string" &&
          typeof p.name === "string" &&
          [p.folders, p.tags].every(
            (a) =>
              Array.isArray(a) &&
              a.every((x) => typeof x === "string" && fold(x)),
          ),
      )
    )
      return list;
  } catch {}
  return [];
}
export function useBots(vault: string) {
  const store = useMemo(() => {
    const key = scoped("kettle:bots:" + vault);
    const get = () => {
      try {
        return localStorage.getItem(key);
      } catch {
        return "invalid";
      }
    };
    function subscribe(fn: () => void) {
      const changed = (e: StorageEvent) => {
        if (e.key === key || e.key === null) fn();
      };
      window.addEventListener("storage", changed);
      window.addEventListener("kettle:bots", fn);
      return () => {
        window.removeEventListener("storage", changed);
        window.removeEventListener("kettle:bots", fn);
      };
    }
    return { key, get, subscribe };
  }, [vault]);
  const raw = useSyncExternalStore(store.subscribe, store.get);
  const list = useMemo(() => parse(raw), [raw]);
  const [error, setError] = useState("");
  function save(next: Profile[]) {
    try {
      if (raw !== store.get() || !list.length) throw Error();
      localStorage.setItem(store.key, JSON.stringify(next));
      window.dispatchEvent(new Event("kettle:bots"));
      setError("");
      return true;
    } catch {
      setError("Couldn’t save bot settings. Check storage and retry.");
      return false;
    }
  }
  return {
    list,
    error,
    current: () => raw === store.get(),
    put: (p: Profile) =>
      save(
        list.some((b) => b.id === p.id)
          ? list.map((b) => (b.id === p.id ? p : b))
          : [...list, p],
      ),
    remove: (id: string) =>
      id !== "default" && save(list.filter((b) => b.id !== id)),
  };
}
export type Bots = ReturnType<typeof useBots>;
export const botLabel = (p: Profile, fallback: Look) =>
  p.name || companionName(fallback).trim() || "Default bot";
export function SwitchBot({
  bots,
  bot,
  look,
  choose,
  disabled,
}: {
  bots: Bots;
  bot?: Profile;
  look: Look;
  choose: (id: string) => void;
  disabled: boolean;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          className="kb-switch"
          aria-label="Switch bot"
          title="Switch bot"
          disabled={disabled}
          variant="ghost"
          size="sm"
        >
          <strong>
            {bot
              ? bot.name || companionName(look).trim() || "AI chat"
              : "Unavailable bot"}
          </strong>
          <ChevronDown />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="sc-gpt-menu kb-menu"
          sideOffset={5}
          collisionPadding={10}
          align="start"
        >
          {bots.list.map((p) => (
            <DropdownMenu.Item key={p.id} onSelect={() => choose(p.id)}>
              <Icon
                face={(p.look || look).face}
                color={(p.look || look).color}
              />
              <span>{botLabel(p, look)}</span>
              {p.id === bot?.id && <Check size={15} />}
            </DropdownMenu.Item>
          ))}
          {bot && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.Item onSelect={() => choose("")}>
                <Plus size={16} />
                New bot
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
function Exclusions({
  kind,
  values,
  options,
  save,
}: {
  kind: "folder" | "tag";
  values: string[];
  options: string[];
  save: (values: string[]) => boolean;
}) {
  const [input, set] = useState("");
  const [focus, show] = useState(false);
  const id = useId(),
    tag = kind === "tag",
    prefix = tag ? "#" : "";
  const label = "Exclude " + kind;
  const Icon = tag ? Hash : Folder;
  const normalized = clean(tag ? input.replace(/^\s*#/, "") : input);
  const ok = (v: string) =>
    !!v &&
    !values.some((s) => fold(s) === fold(v)) &&
    (tag
      ? /^[\p{L}\p{M}\d_/-]+$/u.test(v)
      : !v.split("/").some((x) => x === ".." || x === "."));
  const add = (v: string) => {
    if (ok(v) && save([...values, v])) {
      set("");
      show(false);
    }
  };
  const suggestions = focus
    ? options
        .filter((s) => ok(s) && fold(s).includes(fold(normalized)))
        .slice(0, 6)
    : [];
  return (
    <div
      className="kb-rules"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <label htmlFor={id}>{tag ? "Excluded tags" : "Excluded folders"}</label>
      {values.map((v) => (
        <div className="kb-line" key={v}>
          <Icon size={14} />
          <span>{v}</span>
          <button
            type="button"
            aria-label={"Remove " + prefix + v}
            onClick={() => save(values.filter((s) => s !== v))}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <div className="kb-input">
        <Icon size={15} />
        <input
          id={id}
          aria-label={label}
          placeholder={tag ? "Add a tag" : "Add a folder path"}
          autoComplete="off"
          value={input}
          onFocus={() => show(true)}
          onChange={(e) => {
            set(e.target.value);
            show(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add(normalized);
            }
            if (e.key === "Escape" && focus) {
              e.stopPropagation();
              show(false);
            }
          }}
        />
        <button
          type="button"
          aria-label={label + " now"}
          disabled={!ok(normalized)}
          onClick={() => add(normalized)}
        >
          <Plus size={16} />
        </button>
      </div>
      {suggestions.length > 0 && (
        <div className="kb-options">
          {suggestions.map((s) => (
            <button type="button" key={s} onClick={() => add(s)}>
              {prefix + s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function BotSettings({
  bot,
  bots,
  v,
  fallback,
  look,
  choose,
  initial,
}: {
  bot: Profile;
  bots: Bots;
  v: Vault;
  fallback: Look;
  look: Look;
  choose: (id: string) => void;
  initial: boolean;
}) {
  const [mode, edit] = useState(initial ? "new" : "");
  const [name, set] = useState("");
  useEffect(() => {
    if (initial) edit("new");
  }, [initial]);
  const { tags, folders } = useMemo(() => {
    const tags = new Set<string>(),
      folders = new Set<string>();
    for (const [path, body] of Object.entries(v)) {
      let i = path.indexOf("/");
      while (i > 0) {
        folders.add(path.slice(0, i));
        i = path.indexOf("/", i + 1);
      }
      if (/\.md$/i.test(path)) for (const t of tagsOf(body)) tags.add(t);
    }
    return { tags: [...tags].sort(), folders: [...folders].sort() };
  }, [v]);
  const duplicate = bots.list.some(
    (b) =>
      (mode === "new" || b.id !== bot.id) &&
      fold(botLabel(b, fallback)) === fold(name),
  );
  function submit() {
    if (duplicate || !name.trim()) return;
    const p =
      mode === "new"
        ? {
            ...base,
            id: crypto.randomUUID(),
            name: name.trim(),
            look: nextLook(bots.list.map((b) => b.look || fallback)),
          }
        : { ...bot, name: name.trim() };
    if (bots.put(p)) {
      edit("");
      set("");
      if (mode === "new") choose(p.id);
    }
  }
  return (
    <div className="kb-settings">
      <div className="kb-line">
        <Icon face={look.face} color={look.color} />
        <b>{botLabel(bot, look)}</b>
        <button
          aria-label="Rename bot"
          title="Rename bot"
          onClick={() => {
            edit("rename");
            set(botLabel(bot, look));
          }}
        >
          <Pencil size={14} />
        </button>
        {bot.id !== "default" && (
          <button
            aria-label="Delete bot"
            title="Delete bot"
            onClick={async () => {
              if (
                confirm(
                  "Delete this bot? Its chats will remain readable in history.",
                ) &&
                await disconnectBot(bot.id) && bots.remove(bot.id)
              )
                choose("default");
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {!mode ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            edit("new");
            set("");
          }}
        >
          <Plus />
          New bot
        </Button>
      ) : (
        <>
          <input
            autoFocus
            aria-label="Bot name"
            placeholder="Bot name"
            maxLength={32}
            value={name}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {duplicate && <small>That name is already in use.</small>}
          <div className="kb-line">
            <Button
              size="sm"
              disabled={!name.trim() || duplicate}
              onClick={submit}
            >
              {mode === "new" ? "Create bot" : "Save name"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => edit("")}>
              Cancel
            </Button>
          </div>
        </>
      )}
      <Exclusions
        kind="folder"
        options={folders}
        values={bot.folders}
        save={(folders) =>
          bots.put({ ...bot, folders, revision: crypto.randomUUID() })
        }
      />
      <Exclusions
        kind="tag"
        options={tags}
        values={bot.tags}
        save={(tags) =>
          bots.put({ ...bot, tags, revision: crypto.randomUUID() })
        }
      />
      <small>
        Includes subfolders and nested tags. Changes start fresh context.
        Earlier messages stay visible on this device.
      </small>
    </div>
  );
}
