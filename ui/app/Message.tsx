import { memo, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  FileText,
  Library,
  Pencil,
  RotateCcw,
  Search,
  CircleDot,
  Wrench,
} from "lucide-react";
import { Bot, BlobContext } from "../Bot";
import { studio } from "../sculpt";
import type { Step } from "./api";
import { plain, render } from "./markdown";
import { navigate } from "./route";
import type { LocalMessage, Mood, Session } from "./sessions";
import { lookup, requestNodes, toast, useApp } from "./store";

// One rendered face per character and colour, shared by every finished reply.
const faces = new Map<string, string>();
function faceUrl(face: number, color: string) {
  const key = face + color;
  let url = faces.get(key);
  if (!url) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    studio(canvas, face, color)({ yaw: 0, pitch: 0, roll: 0, lift: 0, stretch: 1, blink: 1, gazeX: 0, gazeY: 0, joy: 0 });
    url = canvas.toDataURL();
    faces.set(key, url);
  }
  return url;
}
export function Avatar({ mood }: { mood?: Mood }) {
  const { look } = useContext(BlobContext);
  return (
    <span className="fa-avatar" aria-hidden="true">
      {mood ? <Bot state={mood} /> : <img alt="" src={faceUrl(look.face, look.color)} />}
    </span>
  );
}

const stepIcon = (tool: string) =>
  tool === "search_graph" ? Search : tool === "get_proposition" ? CircleDot : tool === "list_sources" ? Library : tool === "read_source" ? FileText : Wrench;
/** "Searched your graph and read 2 sources" */
export function summarise(steps: Step[]) {
  const count = (tool: string) => steps.filter((s) => s.tool === tool).length;
  const phrases: string[] = [];
  if (count("search_graph")) phrases.push("searched your graph" + (count("search_graph") > 1 ? " " + count("search_graph") + " times" : ""));
  if (count("get_proposition"))
    phrases.push("looked at " + count("get_proposition") + (count("get_proposition") === 1 ? " proposition" : " propositions"));
  if (count("list_sources")) phrases.push("listed your sources");
  const read = new Set(steps.filter((s) => s.tool === "read_source").map((s) => s.detail || s.label)).size;
  if (read) phrases.push("read " + (read === 1 ? "a source" : read + " sources"));
  const other = steps.length - ["search_graph", "get_proposition", "list_sources", "read_source"].reduce((n, t) => n + count(t), 0);
  if (other) phrases.push("used " + other + (other === 1 ? " tool" : " tools"));
  const text = phrases.length > 1 ? phrases.slice(0, -1).join(", ") + " and " + phrases.at(-1) : phrases[0] || "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Steps({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const last = steps.at(-1)!;
  const LastIcon = stepIcon(last.tool);
  return (
    <div className="fa-steps" data-live={live || undefined}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <LastIcon />
        <span>
          {live ? (
            <>
              {last.label}
              {last.detail && <em> · {last.detail}</em>}…
            </>
          ) : (
            summarise(steps)
          )}
        </span>
        <ChevronDown className="fa-chevron" />
      </button>
      {open && (
        <ol>
          {steps.map((s, i) => {
            const Icon = stepIcon(s.tool);
            return (
              <li key={i}>
                <Icon />
                <span>
                  <strong>{s.label}</strong>
                  {s.detail && <span> {s.detail}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => toast("Couldn’t copy. Select the text to copy it instead.", { tone: "error" }),
    );
  return [copied, copy] as const;
}

/** Markdown with live citation chips. Clicks on chips open the graph. */
const Markdown = memo(function Markdown({ text, streaming }: { text: string; streaming: boolean }) {
  // Re-render when cited propositions arrive.
  const version = useApp((s) => s.cacheVersion);
  const index = useApp((s) => s.index);
  const { html, cited } = useMemo(() => render(text, lookup, streaming), [text, streaming, version, index]);
  useEffect(() => {
    if (cited.length) requestNodes(cited);
  }, [cited.join()]);
  return (
    <div
      className="fa-md"
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const chip = target.closest<HTMLElement>("[data-node]");
        if (chip?.dataset.node) {
          e.preventDefault();
          navigate({ view: "graph", nodeId: chip.dataset.node });
          return;
        }
        const copy = target.closest<HTMLButtonElement>(".fa-code-copy");
        if (copy) {
          const code = copy.closest(".fa-code")?.querySelector("code")?.textContent || "";
          navigator.clipboard.writeText(code).then(
            () => {
              copy.textContent = "Copied";
              setTimeout(() => (copy.textContent = "Copy"), 1600);
            },
            () => toast("Couldn’t copy. Select the code to copy it instead.", { tone: "error" }),
          );
        }
      }}
    />
  );
});

/** Chips for the propositions a message was sent with. */
function Attached({ ids, known }: { ids: string[]; known?: { id: string; name: string; statement: string }[] }) {
  useApp((s) => s.cacheVersion);
  useApp((s) => s.index);
  useEffect(() => {
    if (!known) requestNodes(ids);
  }, [ids.join()]);
  return (
    <ul className="fa-msg-attached" aria-label="Attached propositions">
      {ids.map((id) => {
        const node = known?.find((n) => n.id === id) ?? lookup(id);
        return (
          <li key={id}>
            {node === null ? (
              <span className="fa-cite" data-missing>
                Deleted proposition
              </span>
            ) : (
              <button
                className="fa-cite"
                data-pending={node ? undefined : ""}
                onClick={() => navigate({ view: "graph", nodeId: id })}
                title={node?.statement}
              >
                {node?.name ?? "Proposition"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Message({
  message,
  session,
  live,
  highlight,
  latest,
  answering,
  children,
}: {
  message: LocalMessage;
  session: Session;
  /** The reply that is streaming now: its avatar is animated. */
  live?: Mood;
  highlight?: boolean;
  /** The last message in the chat: only its reply can be retried. */
  latest?: boolean;
  /** The message answers a question, so there is no text to edit. */
  answering?: boolean;
  /** Extra content under an assistant reply's text, e.g. a question card. */
  children?: ReactNode;
}) {
  const [copied, copy] = useCopy();
  const streaming = message.state === "streaming";
  if (message.role === "user")
    return (
      <div className="fa-msg fa-msg-user" id={"m-" + message.id} data-highlight={highlight || undefined}>
        {!!message.attachments?.length && <Attached ids={message.attachments} known={message.attached} />}
        <div className="fa-bubble">{message.text}</div>
        <div className="fa-msg-actions">
          <button className="fa-icon-btn" aria-label="Copy message" title="Copy" onClick={() => copy(message.text)}>
            {copied ? <Check /> : <Copy />}
          </button>
        </div>
      </div>
    );
  const thinking = streaming && !message.text && !message.steps?.length && !message.question;
  return (
    <article
      className="fa-msg fa-msg-assistant"
      id={"m-" + message.id}
      aria-busy={streaming}
      aria-label="Claude"
      data-highlight={highlight || undefined}
    >
      <div className="fa-msg-head">
        <Avatar mood={live} />
        <span>Claude</span>
      </div>
      {!!message.steps?.length && <Steps steps={message.steps} live={streaming && !message.text && !message.question} />}
      {thinking && (
        <p className="fa-thinking" role="status">
          Thinking<i>.</i>
          <i>.</i>
          <i>.</i>
        </p>
      )}
      {!!message.text && <Markdown text={message.text} streaming={streaming} />}
      {message.state === "stopped" && <p className="fa-msg-note">You stopped this reply.</p>}
      {message.state === "error" && (
        <div className="fa-msg-error" role="alert">
          <AlertCircle />
          <p>{message.error || "Claude couldn’t finish this reply."}</p>
        </div>
      )}
      {children}
      {!streaming && (
        <div className="fa-msg-actions" data-show={message.state ? "always" : undefined}>
          {latest && !!message.state && (
            <>
              <button className="fa-chip-btn" onClick={() => session.retry(message.id)}>
                <RotateCcw /> Retry
              </button>
              {!answering && (
                <button className="fa-chip-btn" onClick={() => session.edit(message.id)}>
                  <Pencil /> Edit message
                </button>
              )}
            </>
          )}
          {!!message.text && (
            <button
              className="fa-icon-btn"
              aria-label="Copy reply"
              title="Copy"
              onClick={() => copy(plain(message.text, lookup))}
            >
              {copied ? <Check /> : <Copy />}
            </button>
          )}
          {message.usd !== undefined && message.usd > 0 && (
            <small title="Estimated cost of this reply">${message.usd < 0.01 ? "<0.01" : message.usd.toFixed(2)}</small>
          )}
        </div>
      )}
    </article>
  );
}
