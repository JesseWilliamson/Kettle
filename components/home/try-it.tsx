"use client";

// The question on the home page, on the app's own card, and the reply to it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import type { QuestionCard } from "@/components/questions/question-card";
import { question, reply, useLesson } from "./lesson";
import { useNear } from "./near";

type Parts = { Card: typeof QuestionCard; render: (text: string) => string };

export function TryIt({ children }: { /** The card as it looks before it can be used. */ children: ReactNode }) {
  const [parts, setParts] = useState<Parts>();
  const answer = useLesson((s) => s.answer);
  const [place, near] = useNear<HTMLDivElement>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!near) return;
    Promise.all([import("@/components/questions/question-card"), import("@/components/questions/question-markdown")]).then(
      ([card, markdown]) => setParts({ Card: card.QuestionCard, render: markdown.renderMarkdown }),
      (e) => console.error("question", e),
    );
  }, [near]);
  useEffect(() => {
    if (tries) place.current?.querySelector<HTMLElement>("input[type=radio]")?.focus({ preventScroll: true });
  }, [tries]);

  return (
    <div ref={place} className="grid *:col-start-1 *:row-start-1 *:min-w-0">
      {/* It stays, unseen, and keeps the open card's room for the reply. */}
      <div className={cn(parts && "invisible")}>{children}</div>
      {parts && (
        // The box for one's reasoning also draws and dictates, and needs the app for that.
        <div className="[&_fieldset>div:has(textarea)]:hidden [&_p:has(>kbd)]:hidden">
          <parts.Card key={tries} question={question} padKey="home" answered={answer} onSubmit={(answer) => useLesson.setState({ answer })} />
          <div role="status">
            {answer && (
              <div className="mt-6 grid animate-in gap-3.5 text-[16px] leading-[1.68] duration-300 ease-app fade-in-0">
                {reply(answer).map((p) => (
                  <div key={p} className="question-md" dangerouslySetInnerHTML={{ __html: parts.render(p) }} />
                ))}
              </div>
            )}
          </div>
          {answer && (
            <Button
              variant="outline"
              className="mt-5 pointer-coarse:h-11"
              onClick={() => {
                useLesson.setState({ answer: undefined });
                setTries(tries + 1);
              }}
            >
              Try another answer
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
