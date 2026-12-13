import { preferences as scopedStorage } from "./account";
import { Select } from "./Select";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Upload, Trash2, RotateCcw } from "lucide-react";
import { Switch } from "radix-ui";
import { bundled } from "./bundled";
import "./theme.css";
export type Theme = {
  name: string;
  css: string;
  author?: string;
  version?: string;
};
export type ThemeSource = { themes: Theme[]; snippets: Theme[] };
type Stored = ThemeSource & { active: string; enabled: string[] };
const defaults: Stored = {
  themes: [],
  snippets: [],
  active: "Default",
  enabled: [],
};
export function useThemes(
  vault: string,
  source: ThemeSource,
  prefs: any,
  pref: (key: string, value: any) => void,
) {
  const [state, State] = useState<Stored>(defaults),
    [error, ErrorText] = useState("");
  const input = useRef<HTMLInputElement>(null),
    snip = useRef<HTMLInputElement>(null);
  const key = "slate:appearance:" + vault;
  useLayoutEffect(() => {
    try {
      const data = JSON.parse(scopedStorage.getItem(key) || "{}");
      const valid = (list: any) =>
        Array.isArray(list)
          ? list.filter(
              (t) => typeof t?.name === "string" && typeof t?.css === "string",
            )
          : [];
      State({
        active: typeof data.active === "string" ? data.active : "Default",
        themes: valid(data.themes),
        snippets: valid(data.snippets),
        enabled: Array.isArray(data.enabled) ? data.enabled : [],
      });
    } catch {
      State(defaults);
    }
  }, [key]);
  function change(patch: Partial<Stored>) {
    const next = { ...state, ...patch };
    try {
      scopedStorage.setItem(key, JSON.stringify(next));
      State(next);
      ErrorText("");
    } catch {
      ErrorText(
        "Appearance storage is full. Remove an imported file and retry.",
      );
    }
  }
  const themes = [
    ...bundled,
    ...state.themes,
    ...source.themes.map((t) => ({ ...t, name: "Vault · " + t.name })),
  ];
  const snippets = [
    ...state.snippets,
    ...source.snippets.map((t) => ({ ...t, name: "Vault · " + t.name })),
  ];
  const current = themes.find((t) => t.name === state.active);
  const css = [
    current?.css || "",
    ...snippets.filter((t) => state.enabled.includes(t.name)).map((t) => t.css),
  ].join("\n");
  useLayoutEffect(() => {
    const body = document.body;
    body.classList.toggle("theme-light", prefs.light);
    body.classList.toggle("theme-dark", !prefs.light);
    body.classList.toggle("light", prefs.light);
    body.dataset.theme = current?.name || "Default";
    body.style.setProperty("--font-text-size", prefs.font + "px");
    if (prefs.accent && prefs.accent !== "#339cff")
      body.style.setProperty("--color-accent", prefs.accent);
    else body.style.removeProperty("--color-accent");
    const tag = document.createElement("style");
    tag.dataset.theme = "vault";
    tag.textContent = css;
    document.head.appendChild(tag);
    window.dispatchEvent(new Event("slate:theme"));
    return () => tag.remove();
  }, [css, current?.name, prefs.light, prefs.font, prefs.accent]);
  function reset() {
    change({ active: "Default", enabled: [] });
    pref("accent", "#339cff");
  }
  useEffect(() => {
    function safe(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        (e.code === "Digit0" || e.key === "0")
      ) {
        e.preventDefault();
        reset();
      }
    }
    window.addEventListener("keydown", safe);
    return () => window.removeEventListener("keydown", safe);
  });
  async function upload(files: FileList | null, snippet = false) {
    try {
      const list = Array.from(files || []),
        file = list.find((f) => f.name.endsWith(".css")),
        meta = list.find((f) => f.name === "manifest.json");
      if (!file) return;
      if (file.size > 1500000 || Number(meta?.size) > 64000)
        throw Error("Choose a CSS file smaller than 1.5 MB.");
      const manifest = meta ? JSON.parse(await meta.text()) : {};
      const css = await file.text(),
        name = String(manifest.name || file.name.slice(0, -4)).trim();
      if (
        !name ||
        name === "Default" ||
        name.startsWith("Vault · ") ||
        bundled.some((t) => t.name === name)
      )
        throw Error("Rename this file before importing.");
      if (!css.trim() || /@import\b/i.test(css))
        throw Error("Choose a nonempty stylesheet without @import.");
      const theme = {
        name,
        css,
        author: String(manifest.author || ""),
        version: String(manifest.version || ""),
      };
      if (snippet)
        change({
          snippets: [...state.snippets.filter((t) => t.name !== name), theme],
        });
      else
        change({
          themes: [...state.themes.filter((t) => t.name !== name), theme],
          active: name,
        });
    } catch (e: any) {
      ErrorText(e.message);
    }
  }
  const controls = (
    <div className="theme-settings">
      <label>
        Theme
        <div className="theme-choice">
          <Select
            aria-label="Theme"
            value={current?.name || "Default"}
            onValueChange={(value) => change({ active: value })}
          >
            <option>Default</option>
            {themes.map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </Select>
          <button
            aria-label="Import theme"
            title="Import theme"
            onClick={(e) => {
              e.preventDefault();
              input.current?.click();
            }}
          >
            <Upload />
          </button>
          {current && state.themes.includes(current) && (
            <button
              aria-label="Remove theme"
              onClick={() =>
                change({
                  active: "Default",
                  themes: state.themes.filter((t) => t !== current),
                })
              }
            >
              <Trash2 />
            </button>
          )}
        </div>
      </label>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".css,.json"
        onChange={(e) => {
          void upload(e.target.files);
          e.target.value = "";
        }}
      />
      <p>
        {current?.author && current.author + " · " + current.version + " · "}
        Import trusted theme.css with an optional manifest.json. Ctrl Shift 0
        resets styles.
      </p>
      <div className="row">
        <b>CSS snippets</b>
        <i />
        <button
          aria-label="Import snippet"
          onClick={() => snip.current?.click()}
        >
          <Upload /> Add
        </button>
        <input
          ref={snip}
          hidden
          type="file"
          accept=".css"
          onChange={(e) => {
            void upload(e.target.files, true);
            e.target.value = "";
          }}
        />
      </div>
      {snippets.map((t) => (
        <label key={t.name}>
          {t.name}
          <i />
          {state.snippets.includes(t) && (
            <button
              aria-label={"Remove " + t.name}
              onClick={() =>
                change({
                  snippets: state.snippets.filter((x) => x !== t),
                  enabled: state.enabled.filter((n) => n !== t.name),
                })
              }
            >
              <Trash2 />
            </button>
          )}
          <Switch.Root
            className="switch"
            checked={state.enabled.includes(t.name)}
            onCheckedChange={(on) =>
              change({
                enabled: on
                  ? [...state.enabled, t.name]
                  : state.enabled.filter((n) => n !== t.name),
              })
            }
          >
            <Switch.Thumb />
          </Switch.Root>
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      <button onClick={reset}>
        <RotateCcw /> Restore default theme
      </button>
    </div>
  );
  return {
    controls,
    themes,
    select: (active: string) => change({ active }),
    reset,
  };
}
