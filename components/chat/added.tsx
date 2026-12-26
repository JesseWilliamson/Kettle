"use client";

// Says under a reply what the graph got with it: propositions Claude added, and
// ideas the answer before it turned out to be missing. Those are read after the
// reply, so they come from the graph, not the chat.
import { useEffect } from "react";
import { CirclePlus } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { failure } from "@/lib/api";
import { navigate } from "@/lib/route";
import type { LocalMessage, Session } from "@/lib/sessions";
import { deleteNode, lookup, requestNodes, useApp } from "@/lib/store";

/** The question whose answer this reply assesses: its first whole reply. */
function assessed(messages: LocalMessage[], reply: LocalMessage) {
  const i = messages.findIndex((m) => m.id === reply.id);
  const asked = messages.slice(0, i).findLastIndex((m, k) => m.question && messages[k + 1].role === "user");
  const earlier = messages.slice(asked + 2, i).some((m) => m.role === "assistant" && !m.state && !m.error);
  return asked < 0 || earlier ? undefined : messages[asked];
}

export function AddedToGraph({ message, session }: { message: LocalMessage; session: Session }) {
  const graph = useApp((s) => s.graph);
  useApp((s) => s.cacheVersion);
  const added = message.added ?? [];
  useEffect(() => {
    if (graph) requestNodes(added.map((a) => a.id));
  }, [graph, added.length]);
  const question = assessed(session.view.messages, message);
  const source = "chat:" + session.view.chatId;
  // Only what this answer brought in, not what the graph had before.
  const gaps = (graph?.nodes ?? []).filter(({ id, provenance: [first] }) => first?.how === "gap" && first.source === source && first.messageId === question?.id && !added.some((a) => a.id === id));
  // An answer has shown it since.
  const shown = (id: string) => !!graph?.recall?.[id] && !graph.recall[id].unshown;
  const gap = (id: string) => (shown(id) ? "In your graph" : "Still to learn, in your graph");
  const rows = [
    ...added
      .filter((a) => lookup(a.id) !== null)
      .map((a) => ({ id: a.id, name: lookup(a.id)?.name ?? a.name, says: a.had ? "Already in your graph" : a.how === "gap" ? gap(a.id) : "Added to your graph", had: a.had })),
    ...gaps.map((n) => ({ id: n.id, name: n.name, says: gap(n.id), had: false })),
  ];
  if (!rows.length) return null;
  const remove = (id: string) =>
    deleteNode(id).then(
      () => toast("Removed from your graph."),
      (e) => toast("Couldn’t remove it. " + failure(e), { tone: "error" }),
    );
  return (
    <ul className="grid gap-1 text-[13px] text-muted-foreground" aria-label="In your graph">
      {rows.map(({ id, name, says, had }) => (
        <li key={id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <CirclePlus className="size-[15px] flex-none text-brand" aria-hidden="true" />
          <span>{says}:</span>
          <button className="fa-cite" title={lookup(id)?.statement} onClick={() => navigate({ view: "graph", nodeId: id })}>
            {name}
          </button>
          {/* Once they have shown it, there is more to lose: the graph asks first. */}
          {!had && !shown(id) && (
            <Button variant="link" size="text" className="text-[13px] pointer-coarse:min-h-10" aria-label={"Remove " + name + " from your graph"} onClick={() => void remove(id)}>
              Remove
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
