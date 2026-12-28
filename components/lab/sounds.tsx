import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ThumbsDown } from "lucide-react";
import { cn } from "cn";
import { SoundCard } from "@/components/speech/sound-card";
import { signs } from "@/components/speech/signs";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { preferences } from "@/lib/account";
import { useSpeaks } from "@/lib/speech/player";
import { everySound, type Entry } from "@/lib/speech/sounds/all";
import { keyOf, playSound } from "@/lib/speech/sounds/play";
import { Frame } from "./stage";

type Verdict = { is: "fine" | "bad"; why?: string };
const HEARD = "learnbetter:lab-sounds";
function saved(): Record<string, Verdict> {
  try {
    return JSON.parse(preferences.getItem(HEARD) || "{}");
  } catch {
    return {};
  }
}

/** Every recording and hum of the speech cards, to be listened to by somebody who can. */
export function Sounds() {
  const all = useMemo(everySound, []);
  const [verdicts, setVerdicts] = useState(saved);
  const [at, setAt] = useState(() => Math.max(0, all.findIndex((e) => e.about.plays && !verdicts[e.id])));
  const [trouble, setTrouble] = useState<string>();
  const entry = all[at];
  const verdict = verdicts[entry.id];
  const speaks = useSpeaks(entry.lang);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => preferences.setItem(HEARD, JSON.stringify(verdicts)), [verdicts]);
  useEffect(() => void list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" }), [at]);

  const hear = ({ about, lang }: Entry) => {
    setTrouble(undefined);
    if (about.plays) playSound(keyOf(about, lang)!, about.plays, lang).catch(() => setTrouble("Couldn’t play that."));
  };
  const go = (to: number) => {
    if (!all[to]) return;
    setAt(to);
    hear(all[to]);
  };
  const judge = (is: Verdict["is"]) => {
    setVerdicts((now) => ({ ...now, [entry.id]: is === "bad" ? { is, why: now[entry.id]?.why } : { is } }));
    // Somebody who says "bad" may want to say why.
    if (is === "bad") return requestAnimationFrame(() => field.current?.focus());
    go(at + 1);
  };
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest("input, textarea")) return;
      const act = { f: () => judge("fine"), b: () => judge("bad"), ArrowDown: () => go(at + 1), ArrowUp: () => go(at - 1), " ": () => hear(entry) }[e.key];
      if (!act || (e.key === " " && (e.target as HTMLElement).closest("button, a"))) return;
      e.preventDefault();
      act();
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  });

  const toHear = all.filter((e) => e.about.plays);
  const done = toHear.filter((e) => verdicts[e.id]).length;
  const bad = all.filter((e) => verdicts[e.id]?.is === "bad");
  const copy = async () => {
    const lines = bad.map((e) => `${e.about.shown} (${e.where}) ${e.about.name}${verdicts[e.id].why ? ": " + verdicts[e.id].why : ""}`);
    await navigator.clipboard.writeText(lines.join("\n"));
    toast("Copied");
  };
  return (
    <>
      <Frame name="Speech sounds" about={`${done} of ${toHear.length} heard${bad.length ? `, ${bad.length} bad` : ""}. Nobody has listened to them yet but you.`} tools={false}>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 [scrollbar-gutter:stable]">
          <div className="mx-auto max-w-[680px]">
            <div className="mb-2 flex items-baseline gap-3 text-[12.5px] text-muted-foreground">
              <span className="flex-1">
                {entry.group} · {entry.where}
              </span>
              <span className="tabular-nums">
                {at + 1} / {all.length}
              </span>
            </div>
            <section aria-label="The sound" className="@container/card">
              <SoundCard key={entry.id} id="sound" about={entry.about} lang={entry.lang} accent={entry.accent} speaks={!!speaks} trouble={trouble} onTrouble={setTrouble} onHear={() => hear(entry)} />
            </section>
            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              <Button variant={verdict?.is === "fine" ? "default" : "outline"} aria-pressed={verdict?.is === "fine"} disabled={!entry.about.plays} onClick={() => judge("fine")}>
                <Check /> Fine <Key>F</Key>
              </Button>
              <Button variant={verdict?.is === "bad" ? "destructive" : "outline"} aria-pressed={verdict?.is === "bad"} onClick={() => judge("bad")}>
                <ThumbsDown /> Bad <Key>B</Key>
              </Button>
              {verdict?.is === "bad" && (
                <Input
                  ref={field}
                  className="h-9 min-w-[200px] flex-1"
                  aria-label="What is wrong with it"
                  placeholder="What’s wrong? Enter goes on"
                  value={verdict.why ?? ""}
                  onChange={(e) => setVerdicts({ ...verdicts, [entry.id]: { is: "bad", why: e.target.value } })}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    e.currentTarget.blur();
                    if (e.key === "Enter") go(at + 1);
                  }}
                />
              )}
              <span className="ml-auto text-[12px] text-faint">
                <Key>Space</Key> again · <Key>↑</Key> <Key>↓</Key> others
              </span>
            </div>
          </div>
        </div>
      </Frame>
      <aside aria-label="All sounds" className="flex min-h-0 flex-col border-l bg-card max-[1100px]:border-t max-[1100px]:border-l-0">
        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {all.map((e, i) => (
            <div key={e.id}>
              {e.group !== all[i - 1]?.group && <h2 className="px-2 pt-3 pb-1 text-[12px] font-[600] text-muted-foreground">{e.group}</h2>}
              <button
                type="button"
                aria-current={i === at}
                className="flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-left text-[13px] hover:bg-accent aria-[current=true]:bg-brand-soft"
                onClick={() => go(i)}
              >
                <span className={cn("min-w-9 flex-none font-medium", signs(e.about.shown))}>{e.about.shown}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {e.about.name}
                  <span className="text-faint"> · {e.where}</span>
                </span>
                {verdicts[e.id]?.is === "fine" ? <Check className="size-3.5 flex-none text-ok" aria-label="Fine" /> : verdicts[e.id] ? <ThumbsDown className="size-3.5 flex-none text-danger" aria-label="Bad" /> : null}
              </button>
            </div>
          ))}
        </div>
        {bad.length > 0 && (
          <section aria-label="The bad ones" className="flex max-h-[38%] flex-none flex-col border-t px-4 pt-3 pb-3.5">
            <div className="mb-1.5 flex items-center">
              <h2 className="flex-1 text-[13px] font-[600]">Bad: {bad.length}</h2>
              <Button variant="outline" size="sm" onClick={() => void copy()}>
                <Copy /> Copy the list
              </Button>
            </div>
            <ul className="min-h-0 overflow-y-auto text-[12.5px] leading-[1.6] text-muted-foreground">
              {bad.map((e) => (
                <li key={e.id}>
                  <button type="button" className="text-left hover:text-foreground" onClick={() => go(all.indexOf(e))}>
                    <b className={cn("font-[600] text-foreground", signs(e.about.shown))}>{e.about.shown}</b> {e.about.name} ({e.where}){verdicts[e.id].why && ": " + verdicts[e.id].why}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </>
  );
}
const Key = ({ children }: { children: string }) => <kbd className="rounded border px-1.5 py-px font-mono text-[10.5px] font-normal opacity-70">{children}</kbd>;
