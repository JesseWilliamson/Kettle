// What a proposition's panel says beside the claim itself: how well the person
// knows it, what a fact check disputes, and where it came from.
import type { ReactNode } from "react";
import { FileText, MessageSquare, NotebookPen, SearchCheck } from "lucide-react";
import { cn } from "cn";
import { Statement } from "@/components/statement";
import { ViewLink } from "@/components/view-link";
import { parseOrigin, type Dispute, type Provenance, type Recall } from "@/lib/api";
import { ago, plural } from "@/lib/format";
import { bandOf, bands } from "@/lib/graph-data";
import { linkToNote } from "@/lib/library";
import type { Target } from "@/lib/route";
import { fromAnswers, originOf } from "@/lib/schema/knowledge";
import { useApp } from "@/lib/store";

export const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="mb-2 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-muted-foreground">{children}</h3>
);

const chances = { likely: "You’d likely recall this", fading: "You might recall this", lost: "You’ve probably forgotten this" };
/** The chance of recalling it now. Not the confidence given with an answer, so it never says "confidence". */
export function HowWell({ recall, provenance }: { recall?: Recall; provenance: Provenance[] }) {
  const band = bandOf(recall);
  const percent = recall && Math.round(recall.now * 100);
  return (
    <section className="border-t pt-3.5 pb-4">
      <Heading>How well you know it</Heading>
      {!recall || band === "untested" ? (
        <>
          {/* An answer from before answers were graded, which couldn't be graded since. */}
          <p className="text-[14.5px] font-[550]">{provenance.some(fromAnswers) ? "No estimate yet" : "Not tested yet"}</p>
          <p className="mt-1 text-[13px] text-pretty text-muted-foreground">
            {provenance.some(fromAnswers)
              ? "You showed you know this before answers were graded. Answer another question about it to see how likely you are to recall it."
              : "Answer a question about it in a chat to find out."}
          </p>
        </>
      ) : (
        <>
          <p className="flex items-baseline justify-between gap-3 text-[14.5px] font-[550]">
            {chances[band]} <span className="tabular-nums">{percent} %</span>
          </p>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: percent + "%", background: bands.find((b) => b.band === band)!.color }} />
          </div>
          <p className="mt-2 text-[13px] text-pretty text-muted-foreground">
            {recall.last === 1 ? "You got it wrong" : "You got it right"} when last tested, {ago(recall.testedAt)}. The chance falls with
            time and rises when you answer well.
          </p>
        </>
      )}
    </section>
  );
}

export function Disputed({ disputes }: { disputes: Dispute[] }) {
  return disputes.map((d) => (
    <section key={d.note + d.claim} className="mb-4 rounded-[11px] border bg-card px-3.5 py-3 text-[13.5px] leading-[1.5]">
      <h3 className="flex items-center gap-2 font-[550]">
        <SearchCheck className="size-[15px] flex-none text-warn" aria-hidden="true" /> A fact check disputes this
      </h3>
      <p className="mt-1.5 text-pretty text-muted-foreground"><Statement text={d.reason} /></p>
      <ViewLink className="mt-1.5 inline-block text-brand-ink underline" to={linkToNote(d.note)}>
        {d.dismissed ? "You kept your wording. See the note" : "See it in the note"}
      </ViewLink>
    </section>
  ));
}

const row = "-mx-2 flex items-center gap-[9px] rounded-[7px] px-2 py-1.5 text-[13.5px]";
const summary = {
  notes: "This came from your notes.",
  answers: "This came from your answers in chats.",
  both: "This is in your notes, and you’ve shown you know it in chats.",
};
/** Where a proposition came from, with a link to each note and answer. */
export function ProvenanceList({ provenance }: { provenance: Provenance[] }) {
  const graph = useApp((s) => s.graph);
  const index = useApp((s) => s.index);
  const chats = useApp((s) => s.chats);
  // A note counts once, whichever of its passages say it.
  const places = [...new Map(provenance.map((p) => [p.source + "|" + (p.messageId ?? ""), p])).values()];
  const place = ({ source, messageId }: Provenance): [Icon: typeof FileText, name: string, to?: Target] | null => {
    const origin = parseOrigin(source);
    if (origin?.kind === "chat") {
      const chat = chats?.find((c) => c.id === origin.id);
      return chat || !chats
        ? [MessageSquare, chat?.title || "Chat", { view: "chat", chatId: origin.id, messageId }]
        : [MessageSquare, "Deleted chat"];
    }
    if (origin?.kind === "note") {
      const note = graph?.notes?.find((n) => n.id === origin.id);
      return note || !graph ? [NotebookPen, note?.name || "Note", linkToNote(origin.id)] : [NotebookPen, "Deleted note"];
    }
    if (origin?.kind === "source") {
      const file = index?.sources.get(origin.id);
      return file || !index ? [FileText, file?.path || file?.name || "Note", linkToNote(origin.id)] : [FileText, "Deleted note"];
    }
    return null;
  };
  const list = (title: string, some: Provenance[]) =>
    some.length > 0 && (
      <ul className="grid gap-px" aria-label={title}>
        {some.slice(0, 20).map((p, i) => {
          const found = place(p);
          if (!found) return null;
          const [Icon, name, to] = found;
          const content = (
            <>
              <Icon className="size-[15px] flex-none text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{name}</span>
            </>
          );
          return (
            <li key={i}>
              {to ? (
                <ViewLink className={cn(row, "hover:bg-accent")} to={to}>
                  {content}
                </ViewLink>
              ) : (
                <span className={cn(row, "text-faint")}>{content}</span>
              )}
            </li>
          );
        })}
        {some.length > 20 && (
          <li className="py-1 text-[12.5px] text-muted-foreground">And {plural(some.length - 20, "more place")}</li>
        )}
      </ul>
    );
  const answers = places.filter((p) => p.source.startsWith("chat:"));
  return (
    <section className="border-t pt-3.5 pb-4">
      <Heading>Provenance</Heading>
      <p className="mb-1 text-[13.5px] text-pretty text-muted-foreground">
        {places.length ? summary[originOf(places)] : "No record of where this came from."}
      </p>
      {list("Notes", places.filter((p) => !answers.includes(p)))}
      {list("Answers", answers)}
    </section>
  );
}
