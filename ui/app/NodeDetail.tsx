import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, FileText, MessageSquare, MessageSquarePlus, Trash2, X } from "lucide-react";
import { api, parseOrigin, type Chain, type NodeDetail as Detail } from "./api";
import { href, navigate } from "./route";
import { startChat } from "./sessions";
import { deleteNode, failure, lookup, remember, requestNodes, toast, useApp } from "./store";
import { Confirm, Spinner, plural } from "./ui";

export function NodeDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const index = useApp((s) => s.index);
  const chats = useApp((s) => s.chats);
  useApp((s) => s.cacheVersion);
  const [fetched, setFetched] = useState<Detail | null>();
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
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
    () => [...new Set([...supportedBy, ...supports].flatMap((c) => [...c.premises, c.conclusion]))].filter((x) => x !== id),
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
    <aside className="fa-detail" aria-labelledby="fa-detail-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="fa-detail-head">
        <span className="fa-eyebrow">Proposition</span>
        <button className="fa-icon-btn" aria-label="Close details" title="Close (Esc)" onClick={onClose}>
          <X />
        </button>
      </div>
      {gone ? (
        <div className="fa-detail-body">
          <h2 id="fa-detail-title" ref={heading} tabIndex={-1}>
            This proposition was deleted
          </h2>
          <p className="fa-muted">It’s no longer in your graph.</p>
        </div>
      ) : !node ? (
        <div className="fa-detail-body" role="status">
          <h2 id="fa-detail-title" ref={heading} tabIndex={-1} className="fa-sr">
            Loading proposition
          </h2>
          {error ? <p className="fa-error">{error}</p> : <Spinner label="Loading proposition" />}
        </div>
      ) : (
        <div className="fa-detail-body">
          <h2 id="fa-detail-title" ref={heading} tabIndex={-1}>
            {node.name}
          </h2>
          <p className="fa-statement">{node.statement}</p>
          {node.aliases.length > 0 && (
            <section className="fa-detail-section">
              <h3>Also phrased as</h3>
              <ul className="fa-aliases">
                {node.aliases.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="fa-detail-section">
            <h3>
              Supported by <span>{supportedBy.length || ""}</span>
            </h3>
            {supportedBy.length ? (
              <ul className="fa-chains">
                {supportedBy.map((c) => (
                  <SupportedBy key={c.id} chain={c} name={name} open={open} />
                ))}
              </ul>
            ) : (
              <p className="fa-muted">Nothing in your graph supports this yet.</p>
            )}
          </section>
          <section className="fa-detail-section">
            <h3>
              Supports <span>{supports.length || ""}</span>
            </h3>
            {supports.length ? (
              <ul className="fa-chains">
                {supports.map((c) => (
                  <Supports key={c.id} chain={c} self={id} name={name} open={open} />
                ))}
              </ul>
            ) : (
              <p className="fa-muted">It doesn’t support anything else yet.</p>
            )}
          </section>
          <section className="fa-detail-section">
            <h3>Came from</h3>
            {origins.length ? (
              <ul className="fa-origins">
                {origins.slice(0, 20).map((p, i) => {
                  const origin = parseOrigin(p.source);
                  if (origin?.kind === "chat") {
                    const chat = chats?.find((c) => c.id === origin.id);
                    return (
                      <li key={i}>
                        {chat || !chats ? (
                          <a href={href({ view: "chat", chatId: origin.id, messageId: p.messageId })}>
                            <MessageSquare />
                            <span>{chat?.title || "Chat"}</span>
                          </a>
                        ) : (
                          <span className="fa-origin-gone">
                            <MessageSquare />
                            <span>Deleted chat</span>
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
                          <a href={href({ view: "sources", sourceId: origin.id })}>
                            <FileText />
                            <span>{source?.path || source?.name || "Source"}</span>
                          </a>
                        ) : (
                          <span className="fa-origin-gone">
                            <FileText />
                            <span>Deleted source</span>
                          </span>
                        )}
                      </li>
                    );
                  }
                  return null;
                })}
                {origins.length > 20 && <li className="fa-muted">And {plural(origins.length - 20, "more place")}</li>}
              </ul>
            ) : (
              <p className="fa-muted">No record of where this came from.</p>
            )}
          </section>
          <div className="fa-detail-actions">
            <button className="fa-btn fa-btn-primary" onClick={() => startChat([node])}>
              <MessageSquarePlus /> Ask about this
            </button>
            <button className="fa-btn fa-btn-quiet-danger" onClick={() => setConfirming(true)}>
              <Trash2 /> Delete
            </button>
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

function NodeLink({ id, name, open }: { id: string; name: (id: string) => string | undefined; open: (id: string) => void }) {
  const label = name(id);
  return (
    <button className="fa-node-link" onClick={() => open(id)} disabled={lookup(id) === null}>
      <i aria-hidden="true" />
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
    <li className="fa-chain">
      {chain.premises.length > 1 && <span className="fa-chain-kind">Together</span>}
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
    <li className="fa-chain">
      <div className="fa-chain-to">
        <ArrowRight aria-label="leads to" />
        <NodeLink id={chain.conclusion} name={name} open={open} />
      </div>
      {others.length > 0 && (
        <div className="fa-chain-with">
          <span className="fa-chain-kind">Together with</span>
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
