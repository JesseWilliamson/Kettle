// What a note adds to the graph, and what a check of its facts found.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronRight, CircleHelp, CircleX, RotateCw, SearchCheck } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { api, failure, type CheckSettings, type Claim, type NoteChecks, type Proposition, type Recall, type Source } from "@/lib/api";
import { plural, when } from "@/lib/format";
import { readAgain } from "@/lib/imports";
import { edit, useNotes } from "@/lib/notes";
import { fromAnswers } from "@/lib/schema/knowledge";
import { loadGraph, useApp } from "@/lib/store";
import { PageLink } from "./pdf-text";

const box = "mt-5 flex-none rounded-xl border bg-card px-4 py-3";
const Working = ({ children }: { children: ReactNode }) => (
  <p className="mt-2 flex items-center gap-2 text-[13.5px] text-muted-foreground" role="status">
    <Spinner className="size-[13px] text-brand" /> {children}
  </p>
);
const Broken = ({ children, retry }: { children: ReactNode; retry: () => void }) => (
  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-danger">
    <CircleX className="size-4" aria-hidden="true" />
    {children}
    <Button variant="link" size="text" className="text-[13.5px]" onClick={retry}>
      <RotateCw /> Try again
    </Button>
  </p>
);
const Plain = ({ children }: { children: ReactNode }) => (
  <p className="mt-1.5 text-[13.5px] text-pretty text-muted-foreground">{children}</p>
);
const overBudget = "This month’s budget is used up.";
const start = (id: string) =>
  api.readNote(id).then(
    () => loadGraph(),
    (e) => void toast("Couldn’t start. " + failure(e), { tone: "error" }),
  );

/** A note says it, but no answer has. */
function Untested({ recall }: { recall?: Recall }) {
  if (recall && !recall.unshown) return null;
  return <span className="flex-none text-[12.5px] text-faint">{recall?.unshown === "gap" ? "Still to learn" : "Not tested yet"}</span>;
}

const first = 4;
/** The pages of a PDF that say it, or the first few. */
const pagesIn = ({ provenance }: Proposition, origin: string) =>
  [...new Set(provenance.flatMap((p) => (p.source === origin && p.page ? [p.page] : [])))].sort((a, b) => a - b).slice(0, 2);
/** The propositions the graph has from a note. `source` is for an imported one. */
export function InGraph({ id, source }: { id: string; source?: Source }) {
  const graph = useApp((s) => s.graph);
  const [all, setAll] = useState(false);
  if (!graph) return null;
  const origin = (source ? "src:" : "note:") + id;
  const has = (item: { provenance: { source: string }[] }) => item.provenance.some((p) => p.source === origin);
  const nodes = graph.nodes.filter(has);
  const chains = graph.chains.filter(has).length;
  const read = graph.checks?.[id]?.read;
  const reading = source ? source.status === "queued" || source.status === "extracting" : read?.state === "running";
  const broken = source ? source.status === "partial" || source.status === "failed" : read?.state === "failed";
  const paused = !source && read?.state === "budget";
  return (
    <section className={box} aria-labelledby="in-graph">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="in-graph" className="text-sm font-semibold">
          In your graph
        </h2>
        {(source || nodes.length > 0) && (
          <p className="text-[12.5px] text-muted-foreground tabular-nums">
            {plural(nodes.length, "proposition")} · {plural(chains, "chain")}
            {!!source?.stats?.linked && <> · {source.stats.linked.toLocaleString()} already in your graph</>}
          </p>
        )}
      </div>
      {reading && (
        <Working>{!source ? "Reading this note" : source.status === "queued" ? "Waiting to be read" : "Reading this file"}</Working>
      )}
      {broken && (
        <Broken
          retry={() =>
            source
              ? void readAgain(source).catch((e) => toast("Couldn’t read it again. " + failure(e), { tone: "error" }))
              : void start(id)
          }
        >
          {(source ? source.error : read?.error) || "Some parts couldn’t be read."}
        </Broken>
      )}
      {paused && <Plain>{overBudget} The rest of this note will be read next month.</Plain>}
      {!nodes.length && !reading && !broken && !paused && (
        <Plain>
          {source
            ? "Nothing in this file was added to your graph."
            : read
              ? "This note makes no claims to add to your graph."
              : "What this note says is added to your graph once you stop editing."}
        </Plain>
      )}
      {nodes.length > 0 && (
        <ul className="-mx-2 mt-1.5">
          {nodes.slice(0, all ? undefined : first).map((node) => (
            <li key={node.id} className="flex items-baseline">
              <ViewLink
                to={{ view: "graph", nodeId: node.id }}
                className="block min-w-0 flex-1 rounded-md px-2 py-1.5 hover:bg-accent"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[13.5px] font-[530]">{node.name}</span>
                  {!node.provenance.some(fromAnswers) && <Untested recall={graph.recall?.[node.id]} />}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground"><Statement text={node.statement} /></span>
              </ViewLink>
              {source?.pdf &&
                pagesIn(node, origin).map((page) => <PageLink key={page} page={page} className="px-2 py-1.5" />)}
            </li>
          ))}
        </ul>
      )}
      {nodes.length > first && (
        <Button variant="link" size="text" className="mt-1 mb-0.5 text-[13px]" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : "Show all " + nodes.length.toLocaleString()}
        </Button>
      )}
    </section>
  );
}

/** What was found when a note's claims were checked. `text` is a written note's words, which corrections can change. */
export function FactCheck({ id, text }: { id: string; text?: string }) {
  const summary = useApp((s) => s.graph?.checks?.[id]);
  const [found, setFound] = useState<NoteChecks>();
  const [settings, setSettings] = useState<CheckSettings>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const version = JSON.stringify(summary ?? null);
  useEffect(() => {
    let current = true;
    api.noteSettings().then(
      (s) => current && setSettings(s),
      () => {},
    );
    return () => void (current = false);
  }, []);
  useEffect(() => {
    let current = true;
    api.noteChecks(id).then(
      (found) => current && (setFound(found), setError("")),
      (e) => current && setError(failure(e, "Couldn’t load the fact check.")),
    );
    return () => void (current = false);
  }, [id, version, attempt]);
  if (!found && !error) return null;
  // A claim that was edited away waits for the next check without its result.
  const claims = (found?.claims ?? []).filter((c) => text === undefined || text.includes(c.quote));
  const disputed = claims.filter((c) => c.verdict === "disputed" && !c.dismissedAt);
  const kept = claims.filter((c) => c.verdict === "disputed" && c.dismissedAt);
  const unverified = claims.filter((c) => c.verdict === "unverified");
  const holds = claims.filter((c) => c.verdict === "holds");
  const check = found?.check;
  const running = check?.state === "running";
  const off = settings?.facts === false;
  const latest = claims.map((c) => c.checkedAt).sort().at(-1) ?? (check?.state === "done" ? check.at : undefined);
  async function dismiss(claim: Claim, dismissed: boolean) {
    const mark = (dismissed: boolean) =>
      setFound((f) => ({
        ...f!,
        claims: f!.claims.map((c) => (c.id === claim.id ? { ...c, dismissedAt: dismissed ? new Date().toISOString() : undefined } : c)),
      }));
    mark(dismissed);
    try {
      await api.dismissClaim(id, claim.id, dismissed);
      void loadGraph();
    } catch (e) {
      mark(!dismissed);
      toast("Couldn’t save that. " + failure(e), { tone: "error" });
    }
  }
  return (
    <section className={box} aria-labelledby="fact-check">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="fact-check" className="text-sm font-semibold">
          Fact check
        </h2>
        {latest && !running && <p className="text-[12.5px] text-muted-foreground">Checked {when(latest)}</p>}
      </div>
      {error && <Broken retry={() => setAttempt(attempt + 1)}>{error}</Broken>}
      {running && <Working>Checking the facts in this note</Working>}
      {check?.state === "failed" && (
        <Broken retry={() => void start(id)}>{check.error || "Some claims couldn’t be checked."}</Broken>
      )}
      {check?.state === "budget" && <Plain>{overBudget} Some claims here haven’t been checked.</Plain>}
      {disputed.map((claim) => (
        <Disputed key={claim.id} claim={claim} note={text === undefined ? undefined : id} onKeep={() => void dismiss(claim, true)} />
      ))}
      <Group icon={<SearchCheck />} title={plural(kept.length, "disputed claim") + " you kept"} claims={kept}>
        {(claim) => (
          <Button variant="link" size="text" className="text-[13px]" onClick={() => void dismiss(claim, false)}>
            Flag it again
          </Button>
        )}
      </Group>
      <Group icon={<CircleHelp />} title={plural(unverified.length, "claim") + " couldn’t be verified"} claims={unverified} />
      <Group
        icon={<Check />}
        title={plural(holds.length, "claim") + (holds.length === 1 ? " holds up" : " hold up")}
        claims={holds}
      />
      {found && !claims.length && !running && !error && !["failed", "budget"].includes(check?.state ?? "") && (
        <Plain>
          {off
            ? "Fact checks are off."
            : check
              ? "Nothing here to check. Opinions, plans and stories are left alone."
              : text === undefined
                ? "This note hasn’t been checked."
                : "Facts are checked once you stop editing."}
        </Plain>
      )}
      {text === undefined && found && !off && !running && !check && (
        <Button variant="outline" size="sm" className="mt-2.5" onClick={() => void start(id)}>
          <SearchCheck /> Check facts
        </Button>
      )}
      <p className="mt-2.5 text-[12.5px] text-pretty text-faint">
        {off || !settings ? "" : settings.web ? "Claims may be looked up on the web. " : "Claims aren’t looked up on the web. "}
        <ViewLink to={{ view: "settings", section: "notes" }} className="underline hover:text-foreground">
          Change this in Settings
        </ViewLink>
      </p>
    </section>
  );
}

const Quote = ({ claim: { quote, page } }: { claim: Claim }) => (
  <blockquote className="border-l-2 pl-2.5 text-[13.5px] break-words whitespace-pre-line">
    {quote}
    {!!page && <PageLink page={page} className="ml-1.5" />}
  </blockquote>
);
const Evidence = ({ claim }: { claim: Claim }) => {
  const pages = claim.evidence?.filter((e) => /^https?:\/\//.test(e.url)) ?? [];
  if (!pages.length) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]" aria-label="Found on the web">
      {pages.map((e) => (
        <li key={e.url} className="max-w-full">
          <a className="block truncate text-brand-ink underline" href={e.url} title={e.url} target="_blank" rel="noopener noreferrer">
            {e.title || e.url}
          </a>
        </li>
      ))}
    </ul>
  );
};
function Disputed({ claim, note, onKeep }: { claim: Claim; note?: string; onKeep: () => void }) {
  const swap = (from: string, to: string) => {
    const text = useNotes.getState().docs[note!]?.text ?? "";
    if (!text.includes(from)) return false;
    edit(note!, { text: text.replace(from, () => to) });
    return true;
  };
  const apply = () => {
    if (!swap(claim.quote, claim.correction!)) return;
    toast("Your note now has the suggested wording.", {
      ms: 8000,
      action: {
        label: "Undo",
        run: () => {
          if (!swap(claim.correction!, claim.quote)) toast("That sentence has changed since, so it was left as it is.");
        },
      },
    });
  };
  return (
    <div className="mt-3 rounded-[10px] border bg-background px-3.5 py-3" role="group" aria-label="Disputed claim">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-[550]">
        <SearchCheck className="size-[15px] text-warn" aria-hidden="true" /> Disputed
      </p>
      <Quote claim={claim} />
      <p className="mt-2 text-[13.5px] text-pretty text-muted-foreground">{claim.reason}</p>
      {claim.correction && (
        <p className="mt-2 text-[13.5px] text-pretty">
          <span className="text-muted-foreground">Suggested wording:</span> {claim.correction}
        </p>
      )}
      <Evidence claim={claim} />
      <div className="mt-2.5 flex flex-wrap gap-2">
        {claim.correction && note && (
          <Button variant="outline" size="sm" className="max-sm:h-10" onClick={apply}>
            Use this wording
          </Button>
        )}
        <Button variant="ghost" size="sm" className="max-sm:h-10" onClick={onKeep}>
          {note ? "Keep mine" : "Dismiss"}
        </Button>
      </div>
    </div>
  );
}
function Group({
  icon,
  title,
  claims,
  children,
}: {
  icon: ReactNode;
  title: string;
  claims: Claim[];
  children?: (claim: Claim) => ReactNode;
}) {
  if (!claims.length) return null;
  return (
    <details className="group mt-2 text-[13.5px]">
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center gap-2 rounded-md py-1 text-muted-foreground hover:text-foreground max-sm:min-h-10",
          "[&::-webkit-details-marker]:hidden [&>svg]:size-[15px]",
        )}
      >
        {icon} {title}
        <ChevronRight className="group-open:rotate-90" aria-hidden="true" />
      </summary>
      <ul className="mt-1.5 mb-1 grid gap-3.5 pl-[23px]">
        {claims.map((claim) => (
          <li key={claim.id}>
            <Quote claim={claim} />
            <p className="mt-1 text-[13px] text-pretty text-muted-foreground">{claim.reason}</p>
            <Evidence claim={claim} />
            {children?.(claim)}
          </li>
        ))}
      </ul>
    </details>
  );
}
