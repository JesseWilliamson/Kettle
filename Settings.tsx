import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  UserRound,
  Check,
  Pipette,
  ChevronLeft,
  CalendarDays,
  ArrowUp,
  ArrowDown,
  Plus,
  Terminal,
  FileSearch,
  ChevronRight,
  Cloud,
  Files,
  Keyboard,
  Palette,
  PenLine,
  Puzzle,
  Search,
  StickyNote,
  Copy,
  History,
  Gauge,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "./ui/button";
import "./Settings.css";

const sections = [
  [
    "Editor",
    PenLine,
    [
      "Default editing mode",
      "Properties in live preview",
      "Readable line length",
      "Show line numbers",
      "Auto-pair brackets and formatting",
      "Slash commands",
      "Editor keybindings (Vim, Helix)",
    ],
  ],
  [
    "Files & links",
    Files,
    [
      "Open folder as vault",
      "Import files",
      "Export notes, canvases and bases as ZIP",
    ],
  ],
  [
    "Appearance",
    Palette,
    [
      "Light theme",
      "Accent color",
      "Font size",
      "Show inline title",
      "Show ribbon",
      "Theme",
      "CSS snippets",
    ],
  ],
  ["Account", UserRound, ["Sign out", "Signed in as"]],
  [
    "Usage & limits",
    Gauge,
    ["AI budget", "AI requests", "Agent tool calls", "Storage", "Files", "Agents"],
  ],
  ["Hotkeys", Keyboard, ["Keyboard shortcuts"]],
  ["Core plugins", Puzzle, ["Enable or disable plugins"]],
  ["AI companion", Palette, ["Character colour", "Character", "Motion speed"]],
  ["Command palette", Terminal, ["Pinned commands"]],
  [
    "Daily notes",
    CalendarDays,
    ["New file location", "Date format", "Template"],
  ],
  [
    "File recovery",
    History,
    ["Save local recovery snapshots", "View snapshots"],
  ],
  [
    "Quick switcher",
    FileSearch,
    ["Show existing files only", "Show attachments"],
  ],
  ["Sync", Cloud, ["Encrypted sync", "Account sync", "Offline launch"]],
  ["Templates", Copy, ["Template folder"]],
  [
    "Unique note creator",
    StickyNote,
    ["Unique note folder", "Unique note template"],
  ],
] as const satisfies readonly [string, LucideIcon, readonly string[]][];
type Page = (typeof sections)[number][0];

export function Settings({ pages }: { pages: Record<Page, ReactNode> }) {
  const [page, setPage] = useState<Page>("Appearance");
  const [query, setQuery] = useState("");
  const [showNav, setShowNav] = useState(false);
  const nav = useRef<HTMLElement>(null),
    body = useRef<HTMLElement>(null),
    search = useRef<HTMLInputElement>(null);
  const text = query.trim().toLowerCase();
  const workspace = 5 + (pages.Account ? 1 : 0) + (pages["Usage & limits"] ? 1 : 0);
  useLayoutEffect(() => {
    const modal = nav.current?.closest<HTMLElement>(".dialog");
    const focus = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowNav(true);
        if (search.current?.offsetWidth) search.current.select();
        else requestAnimationFrame(() => search.current?.select());
      }
    };
    modal?.addEventListener("keydown", focus);
    return () => modal?.removeEventListener("keydown", focus);
  }, []);
  function open(name: Page, term?: string) {
    setPage(name);
    setShowNav(false);
    requestAnimationFrame(() => {
      const panel = body.current;
      if (!panel) return;
      panel.scrollTop = 0;
      const match =
        term &&
        Array.from(
          panel.querySelectorAll<HTMLElement>(
            "label,button,.theme-settings .row,.accent-row",
          ),
        ).find((el) => el.innerText.includes(term.split(" (")[0]));
      if (match) {
        match.scrollIntoView({ block: "center" });
        if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
          match.animate(
            [
              { backgroundColor: "var(--sel)" },
              { backgroundColor: "transparent" },
            ],
            { duration: 1200 },
          );
      }
      panel.focus({ preventScroll: true });
    });
  }
  const links = sections.flatMap(([name, Icon, terms]) => {
    if (!pages[name]) return [];
    const matches = name.toLowerCase().includes(text)
      ? [undefined]
      : terms.filter((t) => t.toLowerCase().includes(text));
    return matches.map((term) => (
      <Button
        variant="ghost"
        key={name + term}
        title={term || name}
        aria-current={name === page ? "page" : undefined}
        onClick={() => open(name, term)}
      >
        <Icon aria-hidden />
        <span>
          {term || name}
          {term && <small>{name}</small>}
        </span>
        <ChevronRight className="prefs-chevron" aria-hidden />
      </Button>
    ));
  });
  return (
    <>
      <nav
        className="prefs-nav"
        data-visible={showNav}
        aria-label="Settings sections"
        ref={nav}
        onKeyDown={(e) => {
          const buttons = Array.from(
            nav.current!.querySelectorAll<HTMLButtonElement>(
              ".prefs-links button",
            ),
          );
          const index = buttons.indexOf(e.target as HTMLButtonElement);
          if (index === -1) {
            if (
              e.target === search.current &&
              ["ArrowDown", "Enter"].includes(e.key) &&
              buttons.length
            ) {
              e.preventDefault();
              buttons[0].focus();
            }
            return;
          }
          if (
            ["ArrowDown", "j", "ArrowUp", "k", "Home", "End"].includes(e.key)
          ) {
            e.preventDefault();
            const next =
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? buttons.length - 1
                  : index + (["ArrowDown", "j"].includes(e.key) ? 1 : -1);
            (buttons[next] || search.current)?.focus();
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            buttons[index].click();
          }
        }}
      >
        <div className="prefs-title">Settings</div>
        <div className="prefs-search">
          <Search aria-hidden />
          <input
            ref={search}
            value={query}
            aria-label="Search settings"
            placeholder="Search settings"
            onChange={(e) => setQuery(e.target.value)}
          />
          {!query ? (
            <kbd aria-hidden>
              {/Mac|iPad|iPhone/.test(navigator.platform) ? "⌘ F" : "Ctrl F"}
            </kbd>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                search.current?.focus();
              }}
            >
              <X />
            </Button>
          )}
        </div>
        <div className="prefs-links">
          {text ? (
            links.length ? (
              links
            ) : (
              <p>No results found.</p>
            )
          ) : (
            <>
              <h3>Workspace</h3>
              {links.slice(0, workspace)}
              <h3>Tools</h3>
              {links.slice(workspace)}
            </>
          )}
        </div>
      </nav>
      <section
        className="prefs-body"
        tabIndex={-1}
        ref={body}
        aria-label={page}
        data-page={page}
      >
        <header>
          <Button variant="ghost" onClick={() => setShowNav(true)}>
            <ChevronLeft aria-hidden /> Settings
          </Button>
          {page}
        </header>
        <div className="prefs-group" key={page}>
          {pages[page]}
        </div>
      </section>
    </>
  );
}

export function CommandPins({
  names,
  pinned,
  save,
}: {
  names: string[];
  pinned: string[];
  save: (names: string[]) => void;
}) {
  const [filter, change] = useState("");
  const matches = names
    .filter(
      (n) =>
        !pinned.includes(n) &&
        n.toLowerCase().includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) => a.localeCompare(b));
  function move(i: number, j: number) {
    const list = pinned.slice();
    list.splice(j, 0, ...list.splice(i, 1));
    save(list);
  }
  return (
    <div className="command-pins">
      <strong>Pinned commands</strong>
      <p>Pinned commands appear first when you open the command palette.</p>
      {pinned.map((name, i) => (
        <div className="row" key={name}>
          <span>{name}</span>
          <i />
          <button
            disabled={!i}
            aria-label={"Move up " + name}
            onClick={() => move(i, i - 1)}
          >
            <ArrowUp />
          </button>
          <button
            disabled={i === pinned.length - 1}
            aria-label={"Move down " + name}
            onClick={() => move(i, i + 1)}
          >
            <ArrowDown />
          </button>
          <button
            aria-label={"Unpin " + name}
            onClick={() => save(pinned.filter((n) => n !== name))}
          >
            <X />
          </button>
        </div>
      ))}
      <input
        placeholder="Find a command…"
        aria-label="Find a command to pin"
        value={filter}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && matches[0]) {
            e.preventDefault();
            save([...pinned, matches[0]]);
            change("");
          }
        }}
      />
      <div className="pin-results">
        {matches.map((name) => (
          <button
            key={name}
            aria-label={"Pin " + name}
            onClick={() => {
              save([...pinned, name]);
              change("");
            }}
          >
            <Plus />
            {name}
          </button>
        ))}
        {!matches.length && <p>No commands found.</p>}
      </div>
    </div>
  );
}

const accents = [
  ["Blue", "#339cff"],
  ["Blue sky", "#65aff2"],
  ["Mint", "#86dfc0"],
  ["Sky", "#84b7ff"],
  ["Iris", "#b398ff"],
  ["Rose", "#f58fae"],
  ["Apricot", "#f5b477"],
] as const;
export function AccentPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const custom = !accents.some(([, color]) => color === value);
  return (
    <span className="accent-picker" role="group" aria-label="Accent colors">
      {accents.map(([name, color]) => (
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label={name}
          aria-pressed={value === color}
          title={name}
          key={name}
          style={{ backgroundColor: color }}
          onClick={(event) => {
            event.preventDefault();
            onChange(color);
          }}
        >
          {value === color && <Check aria-hidden />}
        </Button>
      ))}
      <span className="accent-native" data-custom={custom}>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          title="Custom accent color"
          aria-label="Custom accent color"
        />
        <Pipette aria-hidden />
      </span>
    </span>
  );
}
