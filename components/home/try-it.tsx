"use client";

// The question at the top, on the app's own card, and the reply to it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { reply, useLesson } from "./answer";
import { question } from "./lesson";

/** Asked for as soon as this file is there, not only once React has taken over the page. */
export const card = typeof window === "undefined" ? undefined : import("@/components/questions/question-card");
type Card = typeof import("@/components/questions/question-card").QuestionCard;

export function TryIt({ children }: { /** The card as it looks before it can be used. */ children: ReactNode }) {
  const [Card, setCard] = useState<Card>();
  const answer = useLesson((s) => s.answer);
  const place = useRef<HTMLDivElement>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    card!.then(
      (m) => setCard(() => m.QuestionCard),
      (e) => console.error("question", e),
    );
  }, []);
  useEffect(() => {
    if (tries) place.current?.querySelector<HTMLElement>("input[type=radio]")?.focus({ preventScroll: true });
  }, [tries]);

  return (
    <div className="grid *:col-start-1 *:row-start-1 *:min-w-0">
      {/* It stays, unseen, and keeps the open card's room for the reply. */}
      <div className={cn(Card && "invisible")}>{children}</div>
      {Card && (
        // The box for one's reasoning also draws and dictates, and needs the app for that.
        <div ref={place} className="[&_fieldset>div:has(textarea)]:hidden [&_p:has(>kbd)]:hidden">
          <Card key={tries} question={question} padKey="home" answered={answer} onSubmit={(answer) => useLesson.setState({ answer })} />
          <div role="status">
            {answer && (
              <div className="mt-5 grid animate-in gap-3 text-[15px] leading-[1.68] duration-300 ease-app fade-in-0">
                {reply(answer).map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            )}
          </div>
          {answer && (
            <div className="mt-5 flex flex-wrap gap-2 pointer-coarse:*:h-11">
              <Button asChild>
                <a href="#roll">Roll the coin</a>
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  useLesson.setState({ answer: undefined });
                  setTries(tries + 1);
                }}
              >
                Try another answer
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
