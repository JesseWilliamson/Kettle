"use client";

// A practice session: one question at a time, with nothing else on the page.
// Leaving it loses nothing; it can be gone on with from the practice page.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { RotateCw, X } from "lucide-react";
import { shimmer } from "@/components/chat/steps";
import { PadLayout } from "@/components/draw/panel";
import { EmptyState } from "@/components/empty-state";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { chatPad } from "@/lib/draw/pads";
import { practise, useHome } from "@/lib/practice/home";
import { finishPractice, goOn, nextQuestion, openPractice, over, useLive, type Live } from "@/lib/practice/session";
import { navigate } from "@/lib/route";
import { Answered } from "./answered";
import { Asked } from "./asked";
import { End } from "./end";

const leave = () => navigate({ view: "practice" });
const column = "mx-auto w-[min(680px,calc(100%-48px))] max-sm:w-[calc(100%-32px)]";
/** A second Enter meant for the button before it does nothing to this one. */
const SETTLE = 600;

export function Session({ id }: { id: string }) {
  const live = useLive((s) => s[id]);
  useEffect(() => void openPractice(id), [id]);
  if (live?.status === "ready") return <Open id={id} live={live} />;
  return (
    <Frame>
      {!live || live.status === "loading" ? (
        <div className={cn(column, "mt-[9dvh] animate-pulse")} role="status" aria-label="Loading the session">
          <div className="h-3.5 w-40 rounded-sm bg-secondary" />
          <div className="mt-4 h-5 w-full rounded-sm bg-secondary" />
          <div className="mt-2.5 h-5 w-3/5 rounded-sm bg-secondary" />
        </div>
      ) : live.status === "missing" ? (
        <EmptyState title="This session isn’t here" actions={<Button onClick={leave}>To Practice</Button>}>
          It may be from another account. What you answered in it still counts.
        </EmptyState>
      ) : (
        <EmptyState
          title="Couldn’t open this session"
          actions={
            <Button variant="outline" onClick={() => void openPractice(id)}>
              <RotateCw /> Try again
            </Button>
          }
        >
          {live.error}
        </EmptyState>
      )}
    </Frame>
  );
}

/** The bar with the way out and how far along it is, and what is under it. */
function Frame({ count, children }: { count?: { at: number; done: number; length: number }; children: ReactNode }) {
  return (
    <section className="relative flex min-h-0 flex-col" aria-label="Practice session">
      <header className="relative flex h-[52px] flex-none items-center px-3 max-sm:h-[50px] max-sm:gap-3 max-sm:px-1.5">
        <Button variant="ghost" size="icon" className="z-1 max-sm:size-11" onClick={leave} aria-label="Leave the session" title="Leave. You can go on later.">
          <X />
        </Button>
        {count && (
          <>
            <div
              className="absolute inset-x-0 mx-auto h-1 w-[min(680px,calc(100%-240px))] overflow-hidden rounded-full bg-secondary max-sm:static max-sm:w-auto max-sm:flex-1"
              role="progressbar"
              aria-label="Questions answered"
              aria-valuemin={0}
              aria-valuemax={count.length}
              aria-valuenow={count.done}
            >
              <div className="h-full rounded-full bg-brand transition-[width] duration-300 ease-app" style={{ width: `${(100 * count.done) / count.length}%` }} />
            </div>
            <span className="ml-auto pr-1.5 text-[13px] text-muted-foreground tabular-nums max-sm:ml-0 max-sm:pr-2.5">
              {count.at} of {count.length}
            </span>
          </>
        )}
      </header>
      {children}
    </section>
  );
}

function Open({ id, live }: { id: string; live: Live }) {
  const session = live.session!;
  const { items, length, done } = session;
  const { at, doing } = live;
  const item = items[at];
  const ended = over(live);
  /** The question that is being tried a second time. */
  const [again, setAgain] = useState<string>();
  const trying = !!item?.outcome && again === item.question.id && !(doing === "again" && live.taken);
  // Once it has been sent, the second try is over.
  useEffect(() => {
    if (doing === "again" && live.taken) setAgain(undefined);
  }, [doing, live.taken]);
  const answered = !!item?.answer && !trying;
  const scroller = useRef<HTMLDivElement>(null);
  const stage = `${at}${answered}${trying}`;
  useLayoutEffect(() => {
    if (!answered) scroller.current!.scrollTop = 0;
  }, [stage]);
  const outcome = item?.outcome ?? (item?.answer ? live.outcome : undefined);
  const last = at + 1 >= length || (!!done && at + 1 >= items.length);
  return (
    <Frame count={ended ? undefined : { at: Math.min(at + 1, length), done: items.filter((i) => i.outcome).length, length }}>
      <PadLayout padKey={chatPad(id)} uid={live.uid} shown off={ended || answered || !item} cover>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div key={stage} className={cn(column, "flex min-h-full animate-in flex-col pt-[clamp(16px,8dvh,84px)] pb-8 duration-200 fade-in-0 max-sm:pt-3")}>
            {ended ? (
              <End session={session} live={live} />
            ) : !item ? (
              <Writing id={id} live={live} first={!items.length} />
            ) : answered ? (
              <Answered id={id} item={item} live={live} />
            ) : (
              <Asked key={item.question.id + trying} id={id} item={item} live={live} again={trying} />
            )}
          </div>
        </div>
        {(ended || (answered && outcome) || trying) && (
          <footer className="flex-none border-t bg-background pb-[env(safe-area-inset-bottom)]">
            <div className={cn(column, "flex items-center gap-2 py-3 max-sm:py-2.5 [&_button]:max-sm:h-11")}>
              {ended ? (
                <Finished session={session} />
              ) : trying ? (
                <>
                  <p className="mr-auto text-[13px] text-muted-foreground">A second try is for you. It doesn’t count.</p>
                  <Button variant="ghost" className="-mr-3.5" onClick={() => setAgain(undefined)}>
                    Back
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" className="mr-auto -ml-3.5 max-sm:hidden" onClick={() => void finishPractice(id)}>
                    End session
                  </Button>
                  {item!.outcome && item!.outcome !== "right" && item!.outcome !== "void" && !doing && (
                    <Button variant="outline" className="max-sm:flex-1" onClick={() => setAgain(item!.question.id)}>
                      {item!.retry ? "Try once more" : "Try it again"}
                    </Button>
                  )}
                  <NextButton key={at} last={last} onClick={() => nextQuestion(id)} />
                </>
              )}
            </div>
          </footer>
        )}
      </PadLayout>
    </Frame>
  );
}

function NextButton({ last, onClick }: { last: boolean; onClick: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const since = useRef(Date.now());
  useEffect(() => button.current?.focus({ preventScroll: true }), []);
  return (
    <Button ref={button} className="px-5 max-sm:flex-1" onClick={() => Date.now() - since.current > SETTLE && onClick()}>
      {last ? "Finish" : "Next question"}
    </Button>
  );
}

function Writing({ id, live, first }: { id: string; live: Live; first: boolean }) {
  const working = !!live.doing || !!live.session?.busy;
  if (!working && live.error)
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3" role="alert">
        <p className="text-[15px] text-danger">{live.error}</p>
        <Button variant="outline" onClick={() => goOn(id, true)}>
          <RotateCw /> Try again
        </Button>
      </div>
    );
  return (
    <p className={cn("w-fit text-[15px]", shimmer)} role="status">
      {first ? "Writing the first question…" : "Writing the next question…"}
    </p>
  );
}

function Finished({ session: { length, topic, node } }: { session: NonNullable<Live["session"]> }) {
  const { starting, startError } = useHome();
  return (
    <>
      <p className="mr-auto text-[13px] text-danger max-sm:empty:hidden" role="alert">
        {startError}
      </p>
      <Button variant="outline" className="max-sm:flex-1" disabled={!!starting} onClick={() => void practise({ length, ...(topic ? { topic } : {}), ...(node ? { node } : {}) })}>
        {starting && <Spinner />} Practise more
      </Button>
      <Button className="px-6 max-sm:flex-1" onClick={leave}>
        Done
      </Button>
    </>
  );
}
