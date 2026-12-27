"use client";

// The end of a session: what was practised, what became of it, when to come back.
import { ChevronRight } from "lucide-react";
import { QuestionText } from "@/components/questions/parts";
import { Markdown } from "@/components/chat/markdown";
import { plural } from "@/lib/format";
import { comeBack } from "@/lib/practice/words";
import type { Live } from "@/lib/practice/session";
import type { Change, PracticeAnswer, PracticeSession } from "@/lib/schema/practice";
import { ChangeRow, verdict } from "./answered";
import { Figure } from "./asked";
import { Given } from "./given";

/** Each piece once, from what it was before the session to what it is after it. */
export function changesIn({ items }: Pick<PracticeSession, "items">) {
  const all = new Map<string, Change>();
  for (const change of items.flatMap((i) => i.changes ?? [])) all.set(change.id, { ...change, from: all.has(change.id) ? all.get(change.id)!.from : change.from });
  return [...all.values()];
}
const results = [
  ["right", "right"],
  ["half", "half right"],
  ["wrong", "wrong"],
] as const;

export function End({ session, live }: { session: PracticeSession; live: Live }) {
  const items = session.items.filter((i) => i.outcome);
  const judged = items.filter((i) => i.outcome !== "void");
  const changes = changesIn(session);
  const counts = results.flatMap(([outcome, words]) => {
    const n = judged.filter((i) => i.outcome === outcome).length;
    return n ? [`${n} ${words}`] : [];
  });
  const back = comeBack(session.due ?? []);
  const heading = "text-[13px] font-semibold text-muted-foreground";
  return (
    <div>
      <h1 className="text-[24px] leading-tight font-[660] tracking-[-0.02em]">{judged.length ? plural(judged.length, "question") + " answered" : "Nothing was answered"}</h1>
      <p className="mt-1.5 text-[15px] leading-[1.6] text-muted-foreground tabular-nums">
        {judged.length ? counts.join(", ") + "." : "This session is over. Start another whenever you like."}
        {judged.length > 0 && session.about && ` About “${session.about}”.`}
        {back && " " + back}
      </p>
      {changes.length > 0 && (
        <section className="mt-8" aria-labelledby="practice-changes">
          <h2 id="practice-changes" className={heading}>
            Likely to recall
          </h2>
          <ul className="mt-1 divide-y">
            {changes.map((c) => (
              <ChangeRow key={c.id} change={c} />
            ))}
          </ul>
        </section>
      )}
      {items.length > 0 && (
        <section className="mt-8" aria-labelledby="practice-questions">
          <h2 id="practice-questions" className={heading}>
            The questions
          </h2>
          <ul className="mt-1 divide-y">
            {items.map((item) => {
              const { question, answer, outcome, feedback, drawing } = item;
              const { title, icon } = verdict(outcome!, answer?.choice === "unknown");
              // Closed, a question is its first paragraph, without code or formulas on lines of their own.
              const [first, ...more] = question.question.split(/\n\s*\n/);
              return (
                <li key={question.id}>
                  <details className="group/item">
                    <summary className="flex cursor-pointer list-none items-start gap-3 rounded-sm py-3 outline-offset-1 [&::-webkit-details-marker]:hidden [&_svg]:size-[17px]">
                      <span className="mt-0.5 flex-none">
                        {icon}
                        <span className="sr-only">{title}: </span>
                      </span>
                      <QuestionText text={first} className="line-clamp-2 min-w-0 flex-1 text-[14.5px] leading-normal font-normal group-open/item:line-clamp-none" />
                      <ChevronRight className="mt-0.5 flex-none text-faint transition-[rotate] duration-160 group-open/item:rotate-90" aria-hidden="true" />
                    </summary>
                    <div className="pb-5 pl-[29px] max-sm:pl-0">
                      {more.length > 0 && <QuestionText text={more.join("\n\n")} className="text-[14.5px] leading-normal font-normal" />}
                      <Figure item={item} />
                      <Given item={item} answer={answer as PracticeAnswer} drawing={drawing} sent={live.drawn[question.id]?.first} chatId={session.id} />
                      {feedback && (
                        <div className="mt-4">
                          <Markdown text={feedback} streaming={false} />
                        </div>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
