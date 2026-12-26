import { useEffect, useId, useRef, useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/toaster";
import { failure } from "@/lib/api";
import { isSame, KINDS, type Kind, type Layout } from "@/lib/figures/issues";
import type { Group } from "@/lib/figures/style";
import { edit, foundIn, saveNote, useLab, type Found } from "@/lib/lab";
import type { LabDrawing } from "@/lib/schema/lab";
import { Options, Trying } from "./options";

type Tab = "style" | "issues" | "source";
/** The tab stays when one goes to the next drawing. */
let last: Tab = "style";

export function Panel({ groups, drawing }: { groups: Group[]; drawing?: LabDrawing }) {
  const [tab, setTab] = useState<Tab>(drawing ? last : "style");
  const found = useLab((s) => s.drawn[drawing?.id ?? ""]);
  const edited = useLab((s) => !!drawing && drawing.id in s.edits);
  const stuck = useLab((s) => s.stuck);
  const n = foundIn(found).length;
  const body = "min-h-0 flex-1 overflow-y-auto";
  return (
    <aside data-tab={tab} className="flex min-h-0 flex-col border-l bg-card max-[1100px]:border-t max-[1100px]:border-l-0" aria-label="What can be changed">
      <Tabs value={tab} onValueChange={(t) => setTab(drawing ? (last = t as Tab) : (t as Tab))} className="min-h-0 flex-1 gap-0">
        <TabsList variant="line" className="h-[52px]! w-full justify-start gap-3 border-b px-4 [&>button]:flex-none [&>button]:px-1 [&>button]:text-[13px] [&>button]:after:bottom-[-3px]! [&>button]:after:bg-brand">
          <TabsTrigger value="style">{groups[0] === "teacher" ? "Settings" : "Style"}</TabsTrigger>
          {drawing && (
            <>
              <TabsTrigger value="issues">
                To look at {n > 0 && <span className="rounded-full bg-warn/15 px-1.5 text-[11.5px] text-warn tabular-nums">{n}</span>}
              </TabsTrigger>
              <TabsTrigger value="source">
                Source {edited && <span className="size-1.5 rounded-full bg-brand" aria-label="changed" />}
              </TabsTrigger>
            </>
          )}
        </TabsList>
        {stuck && (
          <p className="border-b px-5 py-2.5 text-[13px] text-danger" role="alert">
            {stuck}
          </p>
        )}
        <TabsContent value="style" className={body}>
          <Options groups={groups} />
        </TabsContent>
        {drawing && (
          <>
            <TabsContent value="issues" className={body}>
              <Issues drawing={drawing} />
            </TabsContent>
            <TabsContent value="source" className="flex min-h-0 flex-1 flex-col">
              <Source drawing={drawing} />
            </TabsContent>
          </>
        )}
      </Tabs>
      <Trying />
    </aside>
  );
}

const SEEN: Record<Layout, string> = { wide: "computer", narrow: "phone" };
function Issues({ drawing }: { drawing: LabDrawing }) {
  const { id } = drawing;
  const drawn = useLab((s) => s.drawn[id]);
  const look = useLab((s) => s.look);
  const room = useLab((s) => s.room);
  const found = foundIn(drawn);
  const kinds = (Object.keys(KINDS) as Kind[]).filter((kind) => found.some((f) => f.issue.kind === kind));
  const isPosed = (f: Found) => !!look?.posed && isSame(look.issue, f.issue);
  /** Hovered, its place stands out. Pressed, its drawing is brought to where it shows. */
  const point = (f?: Found, press = false) => {
    if (!f) return useLab.setState((s) => (s.look?.posed ? {} : { look: undefined }));
    const seen = room === "both" || f.layouts.includes(room);
    const layout = room !== "both" && seen ? room : f.layouts[0];
    if (!press && (!seen || useLab.getState().look?.posed)) return;
    useLab.setState({ look: { id, layout, issue: f.issue, posed: press }, ...(press && !seen ? { room: layout } : {}) });
  };
  return (
    <div className="grid gap-5 px-5 py-4 text-[13px]">
      {found.length ? (
        kinds.map((kind) => (
          <section key={kind} aria-label={KINDS[kind]}>
            <h2 className="mb-1 font-[550]">{KINDS[kind]}</h2>
            <ul className="-mx-2">
              {found.filter((f) => f.issue.kind === kind).map((f) => (
                <li key={f.issue.what}>
                  <button
                    type="button"
                    aria-pressed={isPosed(f)}
                    className="flex w-full items-baseline gap-3 rounded-md px-2 py-1 text-left text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-brand-soft aria-pressed:text-foreground"
                    onPointerEnter={() => point(f)}
                    onPointerLeave={() => point()}
                    onClick={() => (isPosed(f) ? useLab.setState({ look: undefined }) : point(f, true))}
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">{f.issue.what}</span>
                    <span className="text-[12px] text-faint">{[f.issue.when, f.layouts.length === 1 && SEEN[f.layouts[0]]].filter(Boolean).join(", ")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-muted-foreground">{drawn?.type === "wrong" ? "It can’t be drawn. Its source says why." : drawn ? "Nothing was found. Only places that are hard to read are looked for, not whether a drawing is right or clear." : "Looking…"}</p>
      )}
      <Note key={id} drawing={drawing} />
    </div>
  );
}

function Note({ drawing: { id, note = "" } }: { drawing: LabDrawing }) {
  const field = useId();
  const [text, setText] = useState(note);
  const latest = useRef(text);
  latest.current = text;
  const stored = useRef(note);
  const store = () => {
    if (latest.current.trim() === stored.current.trim()) return;
    const was = stored.current;
    stored.current = latest.current;
    saveNote(id, latest.current).catch((e) => {
      stored.current = was;
      toast(failure(e), { tone: "error" });
    });
  };
  useEffect(() => {
    const t = setTimeout(store, 700);
    return () => clearTimeout(t);
  }, [text]);
  // Also when one goes on to the next drawing right after writing.
  useEffect(() => () => store(), []);
  return (
    <div>
      <label htmlFor={field} className="font-[550]">
        What you see
      </label>
      <Textarea id={field} className="mt-1.5 field-sizing-content min-h-[72px] bg-background text-[13px]" maxLength={2000} placeholder="What is wrong with it, in your words" value={text} onChange={(e) => setText(e.target.value)} />
      <p className="mt-1.5 text-[12px] text-faint">Kept beside your local data, for whoever works on the drawings next.</p>
    </div>
  );
}

function Source({ drawing }: { drawing: LabDrawing }) {
  const text = useLab((s) => s.edits[drawing.id] ?? drawing.source);
  const drawn = useLab((s) => s.drawn[drawing.id]);
  const edited = text !== drawing.source;
  const said = drawn?.type === "wrong" ? drawn.problems : (drawn?.advice ?? []);
  return (
    <>
      <Textarea className="min-h-40 flex-1 rounded-none border-0 bg-background px-5 py-4 font-mono text-[12.5px] leading-[1.6] outline-offset-[-2px]" aria-label="What the teacher wrote" spellCheck={false} wrap="off" value={text} onChange={(e) => edit(drawing, e.target.value)} />
      <div className="max-h-[45%] overflow-y-auto border-t px-5 py-3.5 text-[13px]" role="status">
        <div className="flex min-h-7 items-center gap-2">
          <h2 className={cn("flex-1 font-[550]", drawn?.type === "wrong" && "text-danger")}>{drawn?.type === "wrong" ? "It is refused, and the teacher hears" : said.length ? "The teacher is asked once to do better" : "It is taken as it is"}</h2>
          {edited && (
            <Button variant="outline" size="sm" onClick={() => edit(drawing, drawing.source)}>
              Put back
            </Button>
          )}
        </div>
        {said.length > 0 && (
          <ul className="mt-1 grid list-disc gap-1 pl-4 text-muted-foreground">
            {said.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {!said.length && !edited && <p className="text-muted-foreground">Change a line to see what it does. The drawing in the chat stays as it is.</p>}
      </div>
    </>
  );
}
