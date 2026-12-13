import { preferences as scopedStorage } from "./account";
import { Select } from "./Select";
import { useEffect, useState, type ReactNode } from "react";
import { Plus, RotateCcw, Search, X, Keyboard, Check } from "lucide-react";
import "./hotkeys.css";

type Command = [string, () => void, string?];
type Overrides = Map<string, string[]>;
type Bindings = Map<string, { run: () => void; defaultKey?: string }>;
type Capture = { name: string; replace?: string };
const storageKey = "slate:hotkeys:v1";
const platform = /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl";
const label = (s: string) => s.replace(/^Ctrl\b/, platform);
const reserved = new Map([
  ["Ctrl P", "Command palette"],
  ["Ctrl W", "Close tab"],
  ["Ctrl T", "New tab"],
  ["Ctrl Tab", "Next tab"],
  ["Ctrl Shift Tab", "Previous tab"],
  ["Ctrl S", "Save"],
  ["Ctrl A", "Select all"],
  ["Ctrl C", "Copy"],
  ["Ctrl X", "Cut"],
  ["Ctrl V", "Paste"],
  ["Ctrl Shift V", "Paste plain text"],
  ["Ctrl Z", "Undo"],
  ["Ctrl Y", "Redo"],
  ["Ctrl Shift Z", "Redo"],
  ["Ctrl B", "Bold"],
  ["Ctrl I", "Italic"],
  ["Ctrl F", "Find"],
  ["Ctrl H", "Replace"],
  ["Ctrl R", "Reload"],
  ["Ctrl Shift R", "Reload"],
  ["Ctrl Q", "Quit"],
  ["Alt F4", "Close window"],
  ["Alt ArrowLeft", "Navigate back"],
  ["Alt ArrowRight", "Navigate forward"],
  ["Ctrl Shift I", "Developer tools"],
  ["Ctrl L", "Location bar"],
  ["Ctrl F4", "Close tab"],
  ["Ctrl Shift W", "Close window"],
  ["Alt Tab", "Switch application"],
]);
const punctuation: Record<string, string> = {
  Semicolon: ";",
  Comma: ",",
  Period: ".",
  Quote: "'",
  Backquote: "`",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Slash: "/",
  Minus: "-",
  Equal: "=",
};
function keyName(e: KeyboardEvent) {
  if (
    e.isComposing ||
    e.getModifierState("AltGraph") ||
    e.key === "Dead" ||
    e.key === "Process" ||
    e.key === "Unidentified" ||
    (e.ctrlKey && e.metaKey)
  )
    return "";
  if (
    [
      "Control",
      "Meta",
      "Shift",
      "Alt",
      "AltGraph",
      "CapsLock",
      "NumLock",
      "ScrollLock",
    ].includes(e.key)
  )
    return "";
  let base =
    e.key === " " ? "Space" : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (e.shiftKey && /^Digit\d$/.test(e.code)) base = e.code.slice(-1);
  if ((e.shiftKey || e.altKey) && Object.hasOwn(punctuation, e.code))
    base = punctuation[e.code];
  if (e.altKey && /^Key[A-Z]$/.test(e.code) && !/^[A-Z]$/.test(base))
    base = e.code.slice(-1);
  return [
    e.ctrlKey || e.metaKey ? "Ctrl" : "",
    e.altKey ? "Alt" : "",
    e.shiftKey ? "Shift" : "",
    base,
  ]
    .filter(Boolean)
    .join(" ");
}
function valid(key: string) {
  return /^(?:(?:Ctrl (?:Alt )?|Alt )(?:Shift )?(?:[^\s]|Enter|Space|Tab|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-9]|2[0-4]))|(?:Shift )?F(?:[1-9]|1[0-9]|2[0-4]))$/u.test(
    key,
  );
}
function restore() {
  const overrides: Overrides = new Map();
  try {
    const raw = scopedStorage.getItem(storageKey);
    if (!raw) return overrides;
    const obj = JSON.parse(raw);
    if (!Array.isArray(obj) || obj.length > 1000) return overrides;
    for (const pair of obj) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [name, list] = pair;
      if (
        typeof name !== "string" ||
        name.length > 512 ||
        !name.trim() ||
        !Array.isArray(list) ||
        list.length > 12 ||
        !list.every((k) => typeof k === "string" && valid(k))
      )
        continue;
      overrides.set(name, [...new Set(list)]);
    }
  } catch {
    /* Unreadable preferences must never prevent the vault from opening. */
  }
  return overrides;
}
function original(map: Bindings, name: string) {
  const key = map.get(name)?.defaultKey;
  return key ? [key] : [];
}
function effective(map: Bindings, overrides: Overrides, name: string) {
  return overrides.get(name) ?? original(map, name);
}
function ownerOf(
  map: Bindings,
  overrides: Overrides,
  key: string,
  except?: string,
) {
  for (const [name] of map)
    if (name !== except && effective(map, overrides, name).includes(key))
      return name;
  for (const [name, keys] of overrides)
    if (name !== except && !map.has(name) && keys.includes(key)) return name;
}
function guarded(map: Bindings, key: string) {
  if (!reserved.has(key)) return;
  for (const cmd of map.values()) if (cmd.defaultKey === key) return;
  return reserved.get(key);
}
function setKeys(next: Overrides, map: Bindings, name: string, keys: string[]) {
  const builtIn = original(map, name);
  if (builtIn.length === keys.length && builtIn.every((k, i) => keys[i] === k))
    next.delete(name);
  else next.set(name, keys);
}
type PanelProps = {
  map: Bindings;
  overrides: Overrides;
  update: (m: Overrides) => boolean;
};
function HotkeyPanel({ map, overrides, update }: PanelProps) {
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [capture, record] = useState<Capture | null>(null),
    [message, tell] = useState(""),
    [conflict, block] = useState<{ key: string; owner: string } | null>(null),
    [clearAll, confirmClear] = useState(false);
  function cancel() {
    record(null);
    block(null);
    tell("");
    confirmClear(false);
  }
  function save(next: Overrides) {
    if (!update(next)) {
      tell("Could not save shortcuts. Check browser storage or free up space.");
      record(null);
      block(null);
      return;
    }
    cancel();
  }
  function assign(key: string, replaceOwner?: string) {
    if (!capture) return;
    const { name, replace } = capture;
    const current = effective(map, overrides, name);
    const protectedCommand = guarded(map, key);
    if (protectedCommand) {
      tell(
        label(key) +
          " is reserved for " +
          protectedCommand +
          ". Try another shortcut.",
      );
      block(null);
      return;
    }
    const owner = ownerOf(map, overrides, key, name);
    if (owner && owner !== replaceOwner) {
      block({ key, owner });
      tell("");
      return;
    }
    if (key === replace) {
      cancel();
      return;
    }
    if (current.includes(key)) {
      tell("This command already uses " + label(key) + ".");
      block(null);
      return;
    }
    const next = new Map(overrides);
    if (owner)
      setKeys(
        next,
        map,
        owner,
        effective(map, overrides, owner).filter((k) => k !== key),
      );
    setKeys(
      next,
      map,
      name,
      replace
        ? current.map((k) => (k === replace ? key : k))
        : [...current, key],
    );
    save(next);
  }
  useEffect(() => {
    if (!capture) return;
    function keydown(e: KeyboardEvent) {
      if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        cancel();
        return;
      }
      if (
        e.key === "Enter" &&
        conflict &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      )
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        cancel();
        return;
      }
      if (e.repeat) return;
      const key = keyName(e);
      if (!key) return;
      if (!valid(key)) {
        block(null);
        tell(
          "Use " + platform + " or Alt with a key, or press a function key.",
        );
        return;
      }
      assign(key);
    }
    window.addEventListener("keydown", keydown, true);
    return () => window.removeEventListener("keydown", keydown, true);
  });
  function reset(name: string) {
    const key = map.get(name)?.defaultKey;
    const owner = key && ownerOf(map, overrides, key, name);
    if (owner && key) {
      cancel();
      tell(
        "Remove " +
          label(key) +
          " from " +
          owner +
          " before restoring this default.",
      );
      return;
    }
    const next = new Map(overrides);
    next.delete(name);
    save(next);
  }
  const q = query
    .trim()
    .toLowerCase()
    .replace(/[+\s]+/g, " ");
  const names = Array.from(map.keys()).filter((name) => {
    const keys = effective(map, overrides, name);
    if (
      (filter === "changed" && !overrides.has(name)) ||
      (filter === "empty" && keys.length) ||
      (filter === "assigned" && !keys.length)
    )
      return false;
    return (name + " " + keys.map(label).join(" ")).toLowerCase().includes(q);
  });
  return (
    <div
      className="hk-panel"
      onPointerDownCapture={(e) => {
        if (capture && !(e.target as Element).closest(".hk-capturing"))
          cancel();
      }}
    >
      <div className="hk-filters">
        <div>
          <Search />
          <input
            autoFocus
            aria-label="Search hotkeys"
            placeholder="Search commands or shortcuts…"
            value={query}
            onChange={(e) => {
              cancel();
              setQuery(e.target.value);
            }}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              <X />
            </button>
          )}
        </div>
        <Select
          aria-label="Filter hotkeys"
          value={filter}
          onValueChange={(value) => {
            cancel();
            setFilter(value);
          }}
        >
          <option value="all">All commands</option>
          <option value="assigned">Assigned</option>
          <option value="empty">Unassigned</option>
          <option value="changed">Customized</option>
        </Select>
      </div>
      <div className="hk-summary">
        <span>
          {names.length} {names.length === 1 ? "command" : "commands"}
        </span>
        {clearAll ? (
          <>
            <button onClick={cancel}>Cancel</button>
            <button className="hk-confirm" onClick={() => save(new Map())}>
              Restore all defaults
            </button>
          </>
        ) : (
          <button
            disabled={!overrides.size}
            onClick={() => {
              cancel();
              confirmClear(true);
            }}
          >
            <RotateCcw />
            Reset all
          </button>
        )}
      </div>
      {message && (
        <div role="alert" className="hk-warning">
          {message}
        </div>
      )}
      <div className="hk-list">
        {!names.length && <div className="hk-empty">No matching commands</div>}
        {names.map((name) => {
          const keys = effective(map, overrides, name),
            active = capture?.name === name;
          return (
            <div
              key={name}
              className={"hk-row " + (active ? "hk-capturing" : "")}
            >
              <div className="hk-main">
                <span className="hk-name" title={name}>
                  {name}
                </span>
                <div className="hk-binds">
                  {keys.map((k) => (
                    <div key={k} className="hk-chip">
                      <button
                        aria-label={"Change " + label(k) + " for " + name}
                        title="Change shortcut"
                        onClick={() => {
                          cancel();
                          record({ name, replace: k });
                        }}
                      >
                        {label(k)
                          .split(" ")
                          .map((part, index) => (
                            <kbd key={index}>{part}</kbd>
                          ))}
                      </button>
                      <button
                        aria-label={"Remove " + label(k) + " from " + name}
                        title="Remove shortcut"
                        onClick={() => {
                          const next = new Map(overrides);
                          setKeys(
                            next,
                            map,
                            name,
                            keys.filter((x) => x !== k),
                          );
                          save(next);
                        }}
                      >
                        <X />
                      </button>
                    </div>
                  ))}
                </div>
                {overrides.has(name) && (
                  <button
                    title="Restore default"
                    aria-label={"Reset " + name}
                    onClick={() => reset(name)}
                  >
                    <RotateCcw />
                  </button>
                )}
                <button
                  disabled={keys.length >= 12}
                  aria-label={"Add shortcut for " + name}
                  title="Add shortcut"
                  onClick={() => {
                    cancel();
                    if (!active) record({ name });
                  }}
                >
                  {active ? <X /> : <Plus />}
                </button>
              </div>
              {active && (
                <div role="status" className="hk-status">
                  {conflict ? (
                    <>
                      <div>
                        {label(conflict.key)} is assigned to{" "}
                        <strong>{conflict.owner}</strong>.
                      </div>
                      <button onClick={cancel}>Cancel</button>
                      <button
                        className="hk-confirm"
                        onClick={() => assign(conflict.key, conflict.owner)}
                      >
                        <Check />
                        Reassign
                      </button>
                    </>
                  ) : (
                    <>
                      <Keyboard />
                      Press a shortcut
                      {capture.replace
                        ? " to replace " + label(capture.replace)
                        : ""}
                      . Escape cancels.
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function useHotkeys(
  commands: Command[],
  enabled: boolean,
): {
  panel: ReactNode;
  handle: (e: KeyboardEvent) => boolean;
  shortcut: (label: string) => string | undefined;
} {
  const [overrides, setOverrides] = useState(restore);
  const map: Bindings = new Map();
  for (const [name, run, key] of commands)
    if (!map.has(name))
      map.set(name, {
        run,
        defaultKey: key || (name === "Rename or move" ? "F2" : undefined),
      });
  function update(next: Overrides) {
    try {
      if (!next.size) scopedStorage.removeItem(storageKey);
      else scopedStorage.setItem(storageKey, JSON.stringify([...next]));
      setOverrides(next);
      return true;
    } catch {
      return false;
    }
  }
  function handle(e: KeyboardEvent) {
    if (!enabled || !overrides.size || e.defaultPrevented || e.isComposing)
      return false;
    const key = keyName(e);
    if (!key || guarded(map, key)) return false;
    const matches = Array.from(map.keys()).filter((name) =>
      effective(map, overrides, name).includes(key),
    );
    if (matches.length === 1 && overrides.has(matches[0])) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) map.get(matches[0])!.run();
      return true;
    }
    // Swallow removed native defaults before the application's ordinary key handler.
    if (
      !matches.length &&
      Array.from(map).some(
        ([name, cmd]) => cmd.defaultKey === key && overrides.has(name),
      )
    ) {
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    return false;
  }
  const shortcut = (name: string) =>
    effective(map, overrides, name).map(label).join(" / ") || undefined;
  return {
    panel: <HotkeyPanel {...{ map, overrides, update }} />,
    handle,
    shortcut,
  };
}
