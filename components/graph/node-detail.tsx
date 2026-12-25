import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, FileText, MessageSquare, MessageSquarePlus, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { Confirm } from "@/components/confirm";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { api, failure, parseOrigin, type Chain, type NodeDetail as Detail } from "@/lib/api";
import { plural } from "@/lib/format";
import { navigate } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { deleteNode, lookup, remember, requestNodes, useApp } from "@/lib/store";

const originRow = "-mx-2 flex items-center gap-[9px] rounded-[7px] px-2 py-1.5 text-[13.5px]";
const originLink = cn(originRow, "hover:bg-accent");

/** The panel of one proposition: what it says, its chains and where it came from. */
export function NodeDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const index = useApp((s) => s.index);
  const chats = useApp((s) => s.chats);
  useApp((s) => s.cacheVersion);
  const [fetched, setFetched] = useState<Detail | null>();
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    let live = true;
    setFetched(undefined);
    setError("");
    api.node(id).then(
      (d) => {
        if (!live) return;
        setFetched(d);
        if (d) remember(id, d.node);
      },
      (e) => live && setError(failure(e, "Couldn’t load this proposition.")),
    );
    return () => {
      live = false;
    };
  }, [id]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [id]);
  // The loaded graph is kept fresh by polling, so prefer it once it has the node.
  const inGraph = index?.nodes.get(id);
  const node = inGraph ?? fetched?.node ?? lookup(id) ?? undefined;
  const supportedBy = inGraph ? index!.supportedBy.get(id) || [] : fetched?.supportedBy || [];
  const supports = inGraph ? index!.supports.get(id) || [] : fetched?.supports || [];
  const related = useMemo(
    () =>
      [...new Set([...supportedBy, ...supports].flatMap((c) => [...c.premises, c.conclusion]))].filter((x) => x !== id),
    [supportedBy, supports, id],
  );
  useEffect(() => requestNodes(related), [related.join()]);
  const gone = fetched === null && !inGraph;
  const name = (nid: string) => lookup(nid)?.name;
  const open = (nid: string) => navigate({ view: "graph", nodeId: nid });
  const origins = useMemo(() => {
    const seen = new Set<string>();
    return (node?.provenance || []).filter((p) => {
      const k = p.source + "|" + (p.messageId || "");
      return !seen.has(k) && seen.add(k);
    });
  }, [node]);
  return (
    <aside
      // Beside the canvas when there is room, over it when not.
      className="flex min-h-0 w-96 flex-none animate-[graph-panel_180ms_var(--ease)] flex-col overflow-y-auto overscroll-contain border-l bg-background max-[1100px]:absolute max-[1100px]:top-16 max-[1100px]:right-3 max-[1100px]:bottom-3 max-[1100px]:z-4 max-[1100px]:w-[min(372px,calc(100%-24px))] max-[1100px]:rounded-2xl max-[1100px]:border max-[1100px]:border-input max-[1100px]:bg-raised max-[1100px]:shadow-pop dark:max-[1100px]:bg-[#242424] max-[640px]:inset-x-0 max-[640px]:top-auto max-[640px]:bottom-0 max-[640px]:max-h-[58%] max-[640px]:w-auto max-[640px]:animate-[graph-panel-up_180ms_var(--ease)] max-[640px]:rounded-t-[18px] max-[640px]:rounded-b-none max-[640px]:border-b-0 max-[640px]:pb-[env(safe-area-inset-bottom)]"
      aria-labelledby={titleId}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div className="sticky top-0 z-1 flex items-center justify-between bg-inherit pt-2.5 pr-2.5 pl-5">
        <span className="text-[11.5px] font-[650] tracking-[0.06em] text-faint uppercase">Proposition</span>
        <Button variant="ghost" size="icon" aria-label="Close details" title="Close (Esc)" onClick={onClose}>
          <X />
        </Button>
      </div>
      {gone ? (
        <div className="px-5 pt-0.5 pb-6">
          <h2
            id={titleId}
            ref={heading}
            tabIndex={-1}
            className="mt-0.5 mb-2.5 text-[21px] leading-[1.28] font-[650] tracking-[-0.015em] wrap-anywhere outline-none"
          >
            This proposition was deleted
          </h2>
          <p className="text-muted-foreground">It’s no longer in your graph.</p>
        </div>
      ) : !node ? (
        <div className="px-5 pt-0.5 pb-6" role="status">
          <h2 id={titleId} ref={heading} tabIndex={-1} className="sr-only">
            Loading proposition
          </h2>
          {error ? <p className="text-danger">{error}</p> : <Spinner label="Loading proposition" />}
        </div>
      ) : (
        <div className="px-5 pt-0.5 pb-6">
          <h2
            id={titleId}
            ref={heading}
            tabIndex={-1}
            className="mt-0.5 mb-2.5 text-[21px] leading-[1.28] font-[650] tracking-[-0.015em] wrap-anywhere outline-none"
          >
            {node.name}
          </h2>
          <p className="mb-[18px] text-[15px] leading-[1.62] text-pretty">{node.statement}</p>
          {node.aliases.length > 0 && (
            <section className="border-t pt-3.5 pb-4">
              <h3 className="mb-2 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
                Also phrased as
              </h3>
              <ul className="flex flex-wrap gap-1.5">
                {node.aliases.map((a) => (
                  <li
                    key={a}
                    className="rounded-[7px] bg-secondary px-[9px] py-[3px] text-[12.5px] text-muted-foreground"
                  >
                    {a}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="border-t pt-3.5 pb-4">
            <h3 className="mb-2 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
              Supported by <span className="font-medium text-faint tabular-nums">{supportedBy.length || ""}</span>
            </h3>
            {supportedBy.length ? (
              <ul className="grid gap-2">
                {supportedBy.map((c) => (
                  <SupportedBy key={c.id} chain={c} name={name} open={open} />
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">Nothing in your graph supports this yet.</p>
            )}
          </section>
          <section className="border-t pt-3.5 pb-4">
            <h3 className="mb-2 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
              Supports <span className="font-medium text-faint tabular-nums">{supports.length || ""}</span>
            </h3>
            {supports.length ? (
              <ul className="grid gap-2">
                {supports.map((c) => (
                  <Supports key={c.id} chain={c} self={id} name={name} open={open} />
                ))}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">It doesn’t support anything else yet.</p>
            )}
          </section>
          <section className="border-t pt-3.5 pb-4">
            <h3 className="mb-2 flex items-baseline gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
              Came from
            </h3>
            {origins.length ? (
              <ul className="grid gap-px">
                {origins.slice(0, 20).map((p, i) => {
                  const origin = parseOrigin(p.source);
                  if (origin?.kind === "chat") {
                    const chat = chats?.find((c) => c.id === origin.id);
                    return (
                      <li key={i}>
                        {chat || !chats ? (
                          <ViewLink
                            className={originLink}
                            to={{ view: "chat", chatId: origin.id, messageId: p.messageId }}
                          >
                            <MessageSquare className="size-[15px] text-muted-foreground" />
                            <span className="truncate">{chat?.title || "Chat"}</span>
                          </ViewLink>
                        ) : (
                          <span className={cn(originRow, "text-faint")}>
                            <MessageSquare className="size-[15px] text-muted-foreground" />
                            <span className="truncate">Deleted chat</span>
                          </span>
                        )}
                      </li>
                    );
                  }
                  if (origin?.kind === "source") {
                    const source = index?.sources.get(origin.id);
                    return (
                      <li key={i}>
                        {source || !index ? (
                          <ViewLink className={originLink} to={{ view: "sources", sourceId: origin.id }}>
                            <FileText className="size-[15px] text-muted-foreground" />
                            <span className="truncate">{source?.path || source?.name || "Source"}</span>
                          </ViewLink>
                        ) : (
                          <span className={cn(originRow, "text-faint")}>
                            <FileText className="size-[15px] text-muted-foreground" />
                            <span className="truncate">Deleted source</span>
                          </span>
                        )}
                      </li>
                    );
                  }
                  return null;
                })}
                {origins.length > 20 && (
                  <li className="py-1 text-[12.5px] text-muted-foreground">
                    And {plural(origins.length - 20, "more place")}
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-[13.5px] text-muted-foreground">No record of where this came from.</p>
            )}
          </section>
          <div className="flex flex-wrap justify-between gap-2 border-t pt-4">
            <Button onClick={() => startChat([node])}>
              <MessageSquarePlus /> Ask about this
            </Button>
            <Button variant="ghost-destructive" onClick={() => setConfirming(true)}>
              <Trash2 /> Delete
            </Button>
          </div>
          <Confirm
            open={confirming}
            onOpenChange={setConfirming}
            title="Delete this proposition?"
            action="Delete proposition"
            run={async () => {
              await deleteNode(id);
              navigate({ view: "graph" }, { replace: true });
              toast("Proposition deleted.");
            }}
          >
            <p>
              “{node.name}” will be removed from your graph
              {supportedBy.length + supports.length
                ? ", along with " + plural(supportedBy.length + supports.length, "chain") + " that use it"
                : ""}
              . This can’t be undone.
            </p>
          </Confirm>
        </div>
      )}
    </aside>
  );
}

function NodeLink({
  id,
  name,
  open,
}: {
  id: string;
  name: (id: string) => string | undefined;
  open: (id: string) => void;
}) {
  const label = name(id);
  return (
    <button
      className="flex w-full items-start gap-[9px] rounded-[7px] px-2 py-1.5 text-left text-[13.5px] leading-[1.4] hover:not-disabled:bg-accent disabled:text-faint [&>i]:bg-brand disabled:[&>i]:bg-faint"
      onClick={() => open(id)}
      disabled={lookup(id) === null}
    >
      <i className="mt-[5px] size-2 flex-none rounded-full" aria-hidden="true" />
      <span>{label ?? (lookup(id) === null ? "Deleted proposition" : "…")}</span>
    </button>
  );
}
function SupportedBy({
  chain,
  name,
  open,
}: {
  chain: Chain;
  name: (id: string) => string | undefined;
  open: (id: string) => void;
}) {
  return (
    <li className="rounded-[11px] border p-1">
      {chain.premises.length > 1 && (
        <span className="block px-2 pt-1 pb-0.5 text-[11.5px] font-semibold text-faint">Together</span>
      )}
      <ul>
        {chain.premises.map((p) => (
          <li key={p}>
            <NodeLink id={p} name={name} open={open} />
          </li>
        ))}
      </ul>
    </li>
  );
}
function Supports({
  chain,
  self,
  name,
  open,
}: {
  chain: Chain;
  self: string;
  name: (id: string) => string | undefined;
  open: (id: string) => void;
}) {
  const others = chain.premises.filter((p) => p !== self);
  return (
    <li className="rounded-[11px] border p-1">
      <div className="flex items-center gap-0.5">
        <ArrowRight className="ml-1.5 size-[15px] text-faint" aria-label="leads to" />
        <NodeLink id={chain.conclusion} name={name} open={open} />
      </div>
      {others.length > 0 && (
        <div className="mt-0.5 ml-1 border-l border-dashed border-input pl-2.5">
          <span className="block px-2 pt-1 pb-0.5 text-[11.5px] font-semibold text-faint">Together with</span>
          <ul>
            {others.map((p) => (
              <li key={p}>
                <NodeLink id={p} name={name} open={open} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
