"use client";

import { ReviewRing } from "@/components/review/ring";
import { Today } from "@/components/review/today";
import { Year } from "@/components/review/year";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { chatAvailable } from "@/lib/account";
import { loadGraph, useApp } from "@/lib/store";
import "./start.css";

/** What a new chat has above its composer: today's review and the year. Where there isn't room for both, the review. */
export function Start() {
  const graph = useApp((s) => s.graph);
  const review = useApp((s) => s.review);
  const failed = useApp((s) => !!s.graphError);
  const fresh = !!graph && !graph.nodes.length && !review?.answers.length;
  return (
    <div className="start">
      <h1 className="sr-only">New chat</h1>
      {review && graph ? (
        <div className="start-group">
          {fresh ? <Beginning imported={!!graph.sources.length} /> : <Today />}
          {!!review.answers.length && (
            <div className="start-year">
              <Year answers={review.answers} closed={review.closed} />
            </div>
          )}
        </div>
      ) : (
        failed && (
          <div className="start-group">
            <p className="text-muted-foreground">Couldn’t load your review.</p>
            <Button variant="outline" onClick={() => void loadGraph()}>
              Try again
            </Button>
          </div>
        )
      )}
    </div>
  );
}

const none: never[] = [];

/** For somebody new: how it begins, between what will be here, faint and still empty. */
function Beginning({ imported }: { imported: boolean }) {
  return (
    <>
      <div className="today">
        <div className="today-ring start-empty">
          <ReviewRing large goal={0} done={0} className="size-full" />
        </div>
        <div className="start-words">
          <p>
            Your review for each day will be here, and the days you learned on. It begins with a chat: ask about something you want to understand, and
            answer the questions that come back.
          </p>
          {!imported && chatAvailable && (
            <p>
              Have notes already?{" "}
              <ViewLink to={{ view: "library" }} className="text-brand-ink underline underline-offset-2">
                Import them into your library
              </ViewLink>{" "}
              for your first review.
            </p>
          )}
        </div>
      </div>
      <div className="start-year start-empty" aria-hidden="true" inert>
        <Year answers={none} closed={none} />
      </div>
    </>
  );
}
