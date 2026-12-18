import { useLayoutEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { flushSync } from "react-dom";
import * as I from "lucide-react";
import { Button } from "./ui/button";
import "./phone.css";

const phoneSize =
  "(max-width: 760px), (pointer: coarse) and (max-width: 960px) and (max-height: 540px)";
export function usePhone() {
  const [phone, setPhone] = useState(
    () => window.matchMedia(phoneSize).matches,
  );
  useLayoutEffect(() => {
    const size = window.matchMedia(phoneSize),
      viewport = window.visualViewport;
    function resize() {
      const root = document.documentElement;
      if (!viewport || viewport.scale === 1) {
        const height = viewport?.height || innerHeight;
        root.style.setProperty("--app-height", height + "px");
        document.body.classList.toggle("slate-compact", height < 300);
        root.style.setProperty("--app-top", (viewport?.offsetTop || 0) + "px");
      }
      document.body.classList.toggle("slate-phone", size.matches);
      setPhone(size.matches);
    }
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    window.addEventListener("resize", resize);
    size.addEventListener("change", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      window.removeEventListener("resize", resize);
      size.removeEventListener("change", resize);
      document.body.classList.remove("slate-phone", "slate-compact");
      document.documentElement.style.removeProperty("--app-height");
      document.documentElement.style.removeProperty("--app-top");
    };
  }, []);
  return phone;
}

type Action = [string, () => void, string?];
type Props = {
  notes: () => void;
  search: () => void;
  create: () => void;
  graph: () => void;
  more: Action[];
  active?: string;
  tabs?: () => void;
  openRight?: () => void;
};
const quick: [string, I.LucideIcon][] = [
  ["Agent memory", I.BrainCircuit],
  ["Study flashcards", I.GraduationCap],
  ["Open AI chat", I.Sparkles],
  ["Open tabs", I.Copy],
  ["Encrypted sync", I.CloudCog],
  ["Settings", I.Settings],
  ["Install app", I.Download],
];
const commandIcons: [RegExp, I.LucideIcon][] = [
  [/daily note/i, I.CalendarDays],
  [/keybinding|hotkey/i, I.Keyboard],
  [/graph/i, I.GitFork],
  [/new tab/i, I.SquarePlus],
  [/reading/i, I.BookOpen],
  [/attachment/i, I.Paperclip],
  [/note details/i, I.PanelRight],
  [/plugins/i, I.Blocks],
  [/sidebar/i, I.PanelLeft],
  [/random/i, I.Shuffle],
  [/recovery/i, I.History],
  [/tab/i, I.PanelsTopLeft],
  [/switcher/i, I.Files],
  [/note/i, I.FileText],
  [/canvas/i, I.LayoutDashboard],
  [/base/i, I.Table2],
  [/template/i, I.Copy],
  [/outline/i, I.List],
  [/backlink/i, I.Link],
  [/properties/i, I.ListTree],
  [/bookmark/i, I.Bookmark],
  [/folder|vault/i, I.Folder],
  [/recording/i, I.Mic],
  [/theme/i, I.Palette],
  [/workspace/i, I.Columns2],
  [/search/i, I.Search],
  [/mode|preview/i, I.SquarePen],
  [/audio|attachment/i, I.Paperclip],
];
const frequent = [
  "Quick switcher",
  "Open today’s daily note",
  "Create new canvas",
  "Create new base",
  "Note details",
  "Show backlinks",
  "Show outline",
  "Show properties",
  "Open local graph",
  "Insert attachment",
  "Start audio recording",
];
export function Phone({
  notes,
  search,
  create,
  graph,
  more,
  active,
  tabs,
  openRight,
}: Props) {
  const [open, show] = useState(false),
    [query, filter] = useState("");
  const close = useRef<HTMLButtonElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointer: number; start: number } | null>(null);
  function endDrag(event: React.PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.pointer !== event.pointerId) return;
    drag.current = null;
    const sheet = event.currentTarget.parentElement!;
    sheet.removeAttribute("data-dragging");
    sheet.style.removeProperty("--sheet-offset");
    if (
      event.type === "pointerup" &&
      event.clientY - start.start > Math.min(sheet.clientHeight * 0.22, 85)
    ) {
      show(false);
      filter("");
    }
  }
  const actions = new Map(more.map(([name, run]) => [name, run]));
  if (tabs && !actions.has("Open tabs")) actions.set("Open tabs", tabs);
  if (openRight && !actions.has("Note details"))
    actions.set("Note details", openRight);
  const pinned = quick.filter(([name]) => actions.has(name));
  const q = query.trim().toLocaleLowerCase();
  const ordered = Array.from(new Set([...frequent, ...actions.keys()])).filter(
    (name) => actions.has(name),
  );
  const rest = ordered
    .map((name) => [name, actions.get(name)!] as const)
    .filter(([name]) =>
      q
        ? name.toLocaleLowerCase().includes(q)
        : !pinned.some(([n]) => n === name),
    );
  function choose(run: () => void) {
    // Close the modal before opening the next one. Keep browser actions
    // like file selection inside the original tap's activation window.
    flushSync(() => {
      show(false);
      filter("");
    });
    run();
  }
  return (
    <>
      <nav className="phone-nav" aria-label="Vault navigation">
        <div className="phone-dock">
          {(
            [
              ["Notes", I.Files, notes],
              ["Search", I.Search, search],
              ...(actions.has("Open AI chat")
                ? [
                    [
                      "AI chat",
                      I.Sparkles,
                      actions.get("Open AI chat")!,
                    ] as const,
                  ]
                : []),
              ["New note", I.Plus, create],
              ["Graph", I.GitFork, graph],
              ["More", I.LayoutGrid, () => show(true)],
            ] as const
          ).map(([name, Icon, run]) => (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label={name}
              key={name}
              ref={name === "More" ? trigger : undefined}
              aria-pressed={name === "More" ? open : active === name}
              onClick={run}
            >
              <Icon aria-hidden="true" />
              {name === "AI chat" ? (
                <span>AI</span>
              ) : name !== "New note" ? (
                <span>{name}</span>
              ) : actions.has("Open AI chat") ? (
                <span>New</span>
              ) : null}
            </Button>
          ))}
        </div>
      </nav>
      <Dialog.Root
        open={open}
        onOpenChange={(flag) => {
          show(flag);
          if (!flag) filter("");
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="phone-scrim" />
          <Dialog.Content
            aria-describedby={undefined}
            className="phone-sheet"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              close.current?.focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (document.activeElement === document.body)
                trigger.current?.focus({ preventScroll: true });
            }}
          >
            <div
              className="phone-sheet-heading"
              onPointerDown={(e) => {
                if (
                  !e.isPrimary ||
                  e.button !== 0 ||
                  (e.target as HTMLElement).closest("button")
                )
                  return;
                e.currentTarget.setPointerCapture(e.pointerId);
                drag.current = { pointer: e.pointerId, start: e.clientY };
                e.currentTarget.parentElement!.setAttribute(
                  "data-dragging",
                  "true",
                );
              }}
              onPointerMove={(e) => {
                if (e.pointerId !== drag.current?.pointer) return;
                e.currentTarget.parentElement!.style.setProperty(
                  "--sheet-offset",
                  Math.max(0, e.clientY - drag.current.start) + "px",
                );
              }}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onLostPointerCapture={endDrag}
            >
              <Dialog.Title>Quick actions</Dialog.Title>
              <Dialog.Close asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  ref={close}
                  aria-label="Close menu"
                >
                  <I.X />
                </Button>
              </Dialog.Close>
            </div>
            {!q && pinned.length > 0 && (
              <div className="phone-pins">
                {pinned.map(([name, Icon]) => (
                  <Button
                    variant="ghost"
                    key={name}
                    onClick={() => choose(actions.get(name)!)}
                  >
                    <Icon />
                    {name}
                  </Button>
                ))}
              </div>
            )}
            <div className="phone-filter">
              <I.Search />
              <input
                aria-label="Find a command"
                placeholder="Find a command"
                value={query}
                autoCorrect="off"
                autoCapitalize="off"
                onChange={(e) => filter(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.nativeEvent.isComposing &&
                    rest.length
                  ) {
                    e.preventDefault();
                    choose(rest[0][1]);
                  }
                }}
              />
              {query && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Clear command search"
                  onClick={() => filter("")}
                >
                  <I.X />
                </Button>
              )}
            </div>
            <div className="phone-commands" key={q}>
              {rest.map(([name, action]) => {
                const Icon =
                  quick.find(([n]) => n === name)?.[1] ||
                  commandIcons.find(([re]) => re.test(name))?.[1] ||
                  I.Command;
                return (
                  <Button
                    variant="ghost"
                    key={name}
                    onClick={() => choose(action)}
                  >
                    <Icon />
                    <span>{name}</span>
                    <I.ChevronRight aria-hidden className="command-chevron" />
                  </Button>
                );
              })}
              {!rest.length && <p>No matching commands</p>}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
