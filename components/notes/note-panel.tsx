"use client";

// Beside a note, closed at first: where it came from, what links to it, what
// the graph has from it, what a check of its facts found, how it was before.
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { CircleX, RotateCw, SearchCheck, X } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { api, failure, type CheckSettings, type Proposition, type Source } from "@/lib/api";
import { properties, splitFront } from "@/lib/editor/front";
import { plural, when } from "@/lib/format";
import { useNotes, type Doc } from "@/lib/notes";
import { fromAnswers } from "@/lib/schema/knowledge";
import { linkedFrom, noteOrigin, type NoteVersion } from "@/lib/schema/notes";
import { loadGraph, useApp } from "@/lib/store";
import { Disputed, Others, Quote } from "./claims";
import { PageLink } from "./page-link";
import type { Checks } from "./use-checks";
import { Versions } from "./versions";

export const startReading = (id: string, all?: boolean) =>
  api.readNote(id, all).then(
    () => loadGraph(),
    (e) => void toast("Couldn’t start. " + failure(e), { tone: "error" }),
  );
const Section = ({ title, more, children }: { title: string; more?: ReactNode; children: ReactNode }) => (
  <section className="border-t py-3.5 first:border-t-0" aria-label={title}>
    <div className="mb-1.5 flex items-baseline justify-between gap-3">
      <h2 className="text-[13px] font-semibold">{title}</h2>
      {more && <p className="text-right text-[12px] text-muted-foreground tabular-nums">{more}</p>}
    </div>
    {children}
  </section>
);
const Working = ({ children }: { children: ReactNode }) => (
  <p className="flex items-center gap-2 py-1 text-[13.5px] text-muted-foreground" role="status">
    <Spinner className="size-[13px] text-brand" /> {children}
  </p>
);
const Broken = ({ children, retry }: { children: ReactNode; retry: () => void }) => (
  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-[13.5px] text-danger">
    <CircleX className="size-4" aria-hidden="true" />
    {children}
    <Button variant="link" size="text" className="text-[13.5px]" onClick={retry}>
      <RotateCw /> Try again
    </Button>
  </p>
);
const Plain = ({ children }: { children: ReactNode }) => <p className="text-[13.5px] text-pretty text-muted-foreground">{children}</p>;

/** Words as people count them; Chinese and Japanese by their signs. */
export function countWords(text: string) {
  const { body } = splitFront(text);
  const signs = body.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  return signs + (body.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, " ").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’_-]*/gu)?.length ?? 0);
}
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt className="truncate text-muted-foreground" title={name}>{name}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </>
);
function About({ doc }: { doc: Doc }) {
  const text = useDeferredValue(doc.text);
  const [words, others] = useMemo(() => [countWords(text), properties(splitFront(text).front).filter((p) => !/^(tags?|icon|wide|alias(es)?)$/i.test(p.key))], [text]);
  return (
    <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 pb-3.5 text-[13.5px]">
      <Fact name="Words">{words.toLocaleString()}</Fact>
      {doc.updatedAt && <Fact name="Edited">{day.format(new Date(doc.updatedAt))}</Fact>}
      {doc.createdAt && !doc.file && <Fact name="Created">{day.format(new Date(doc.createdAt))}</Fact>}
      {doc.file && <Fact name="Imported">{day.format(new Date(doc.file.importedAt))}</Fact>}
      {doc.file && <Fact name="From">{doc.file.path}</Fact>}
      {others.map((p) => (
        <Fact key={p.from} name={p.key}>{p.value || "–"}</Fact>
      ))}
    </dl>
  );
}
function LinkedFrom({ id }: { id: string }) {
  const list = useNotes((s) => s.list);
  const from = useMemo(() => linkedFrom(list ?? [], id), [list, id]);
  if (!from.length) return null;
  return (
    <Section title="Linked from">
      <ul className="-mx-2">
        {from.map((n) => (
          <li key={n.id}>
            <ViewLink to={{ view: "note", noteId: n.id }} className="block truncate rounded-md px-2 py-1.5 text-[13.5px] hover:bg-accent pointer-coarse:py-3">
              {n.icon && <span className="mr-1.5">{n.icon}</span>}
              {n.name}
            </ViewLink>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const first = 4;
/** The pages of a PDF that say it, or the first few. */
const pagesIn = ({ provenance }: Proposition, origin: string) =>
  [...new Set(provenance.flatMap((p) => (p.source === origin && p.page ? [p.page] : [])))].sort((a, b) => a - b).slice(0, 2);
function InGraph({ id, source, left }: { id: string; source?: Source; left?: boolean }) {
  const graph = useApp((s) => s.graph);
  const [all, setAll] = useState(false);
  if (!graph) return null;
  const origin = noteOrigin(id);
  const has = (item: { provenance: { source: string }[] }) => item.provenance.some((p) => p.source === origin);
  const nodes = graph.nodes.filter(has);
  const chains = graph.chains.filter(has).length;
  const read = graph.checks?.[id]?.read;
  const reading = read?.state === "running" || source?.status === "queued" || source?.status === "extracting";
  const error = read?.state === "failed" ? read.error || "Some parts couldn’t be read." : !reading && (source?.status === "partial" || source?.status === "failed") ? source.error || "Some parts couldn’t be read." : "";
  return (
    <Section title="In your graph" more={nodes.length > 0 && plural(nodes.length, "proposition") + " · " + plural(chains, "chain")}>
      {reading && <Working>{source?.status === "queued" ? "Waiting to be read" : "Reading this note"}</Working>}
      {error && <Broken retry={() => void startReading(id, true)}>{error}</Broken>}
      {read?.state === "budget" && <Plain>This month’s budget is used up. The rest will be read next month.</Plain>}
      {!nodes.length && !reading && !error && read?.state !== "budget" && <Plain>Nothing yet</Plain>}
      {nodes.length > 0 && (
        <ul className="-mx-2">
          {nodes.slice(0, all ? undefined : first).map((node) => (
            <li key={node.id} className="flex items-baseline">
              <ViewLink to={{ view: "graph", nodeId: node.id }} className="block min-w-0 flex-1 rounded-md px-2 py-1.5 hover:bg-accent">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[13.5px] font-[530]">{node.name}</span>
                  {!node.provenance.some(fromAnswers) && (!graph.recall?.[node.id] || graph.recall[node.id].unshown) && (
                    <span className="flex-none text-[12px] text-faint">{graph.recall?.[node.id]?.unshown === "gap" ? "Still to learn" : "Not tested yet"}</span>
                  )}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground"><Statement text={node.statement} /></span>
              </ViewLink>
              {pagesIn(node, origin).map((page) => <PageLink key={page} page={page} className="px-2 py-1.5" />)}
            </li>
          ))}
        </ul>
      )}
      {nodes.length > first && (
        <Button variant="link" size="text" className="mt-1 text-[13px] pointer-coarse:min-h-11" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : "Show all " + nodes.length.toLocaleString()}
        </Button>
      )}
      {left && !reading && !error && (
        <Button variant="outline" size="sm" className="mt-2 pointer-coarse:h-11" onClick={() => void startReading(id, true)}>
          Read the rest
        </Button>
      )}
    </Section>
  );
}
function FactCheck({ id, checks, onShow, onUse }: { id: string; checks: Checks; onShow: (id: string) => void; onUse: (id: string) => void }) {
  const { found, claims, disputed, error, retry, dismiss } = checks;
  const [settings, setSettings] = useState<CheckSettings>();
  useEffect(() => {
    let current = true;
    api.noteSettings().then((s) => current && setSettings(s), () => {});
    return () => void (current = false);
  }, []);
  if (!found && !error) return null;
  const check = found?.check;
  const running = check?.state === "running";
  const off = settings?.facts === false;
  const latest = claims.map((c) => c.checkedAt).sort().at(-1) ?? (check?.state === "done" ? check.at : undefined);
  return (
    <Section
      title="Fact check"
      more={
        <ViewLink to={{ view: "settings", section: "notes" }} className="hover:text-foreground hover:underline" aria-label="Fact check settings">
          {off ? "Off" : latest && !running ? when(latest) : "Settings"}
        </ViewLink>
      }
    >
      {error && <Broken retry={retry}>{error}</Broken>}
      {running && <Working>Checking</Working>}
      {check?.state === "failed" && <Broken retry={() => void startReading(id)}>{check.error || "Some claims couldn’t be checked."}</Broken>}
      {check?.state === "budget" && <Plain>This month’s budget is used up.</Plain>}
      <div className="grid gap-2.5 empty:hidden">
        {disputed.map((claim) => (
          <div key={claim.id} className="rounded-lg border px-3 py-2.5">
            <Disputed claim={claim} onUse={() => onUse(claim.id)} onDismiss={() => void dismiss(claim, true)}>
              <button type="button" className="mb-2 block w-full text-left hover:text-foreground" title="Show in the note" onClick={() => onShow(claim.id)}>
                <Quote claim={claim} />
              </button>
            </Disputed>
          </div>
        ))}
      </div>
      <Others claims={claims} onFlag={(claim) => void dismiss(claim, false)} />
      {found && !claims.length && !running && !error && !["failed", "budget"].includes(check?.state ?? "") && !off && <Plain>{check ? "Nothing to dispute" : "Not checked yet"}</Plain>}
      {found && !off && !running && !check && !error && (
        <Button variant="outline" size="sm" className="mt-2 pointer-coarse:h-11" onClick={() => void startReading(id)}>
          <SearchCheck /> Check facts
        </Button>
      )}
    </Section>
  );
}

export type PanelProps = { doc: Doc; checks: Checks; onClose: () => void; onShow: (claim: string) => void; onUse: (claim: string) => void; onVersion: (version: NoteVersion) => void };
export function NotePanel({ doc, checks, onClose, onShow, onUse, onVersion }: PanelProps) {
  const source = useApp((s) => s.index?.sources.get(doc.id));
  return (
    <>
      <header className="flex h-[52px] flex-none items-center justify-between pr-2 pl-5 max-sm:h-[50px]">
        <h2 className="text-sm font-semibold">Details</h2>
        <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Close details" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10">
        <About doc={doc} />
        <LinkedFrom id={doc.id} />
        <InGraph id={doc.id} source={source} left={checks.found?.left} />
        <FactCheck id={doc.id} checks={checks} onShow={onShow} onUse={onUse} />
        <Versions versions={doc.versions ?? []} onOpen={onVersion} />
      </div>
    </>
  );
}
export { Section };
