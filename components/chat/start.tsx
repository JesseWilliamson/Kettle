"use client";

import { Today } from "@/components/review/today";
import { Year } from "@/components/review/year";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { chatAvailable } from "@/lib/account";
import { loadGraph, useApp } from "@/lib/store";
import "./start.css";

/** What a new chat has under its composer: the year, and under it today's review. Where there isn't room for both, the review. */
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
          {!!review.answers.length && (
            <div className="start-year">
              <Year answers={review.answers} closed={review.closed} />
            </div>
          )}
          {fresh ? <Beginning imported={!!graph.sources.length} /> : <Today />}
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

/** For somebody new: the year, faint and still empty, and how it begins. */
function Beginning({ imported }: { imported: boolean }) {
  return (
    <>
      <div className="start-year start-empty" aria-hidden="true" inert>
        <Year answers={none} closed={none} />
      </div>
      <div className="start-words">
        <p>
          The days you learned on will be here, and your review for each day. It begins with a chat: ask about something you want to understand, and answer
          the questions that come back.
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
    </>
  );
}
