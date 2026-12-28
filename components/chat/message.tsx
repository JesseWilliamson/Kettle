"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import { AlertCircle, Check, Copy, Pencil, RotateCcw } from "lucide-react";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ReplyWithPages } from "@/components/interactive/interactive";
import { modelName, ownModel } from "@/lib/schema/models";
import { entriesOf, withoutTokens } from "@/lib/interactive/split";
import { moment, wholeDate } from "@/lib/format";
import { plain } from "@/lib/markdown";
import { navigate } from "@/lib/route";
import type { LocalMessage, Session } from "@/lib/sessions";
import { lookup, requestNodes, useApp } from "@/lib/store";
import { Taught } from "@/components/plot/taught";
import { SentDrawing } from "@/components/draw/picture";
import { TaughtBoard } from "@/components/draw/taught";
import { continueDrawing, continuePlot } from "@/lib/draw/reopen";
import { partsOf } from "@/lib/schema/chat";
import { ReadAloud } from "@/components/voice/read-aloud";
import { SaidAloud } from "@/components/voice/said-aloud";
import { SentFiles } from "./attachments";
import { AddedToGraph } from "./added";
import { LanguageNews } from "./language-news";
import { Markdown } from "./markdown";
import { Sources } from "./sources";
import { LookingUp, shimmer, Steps } from "./steps";

const frame =
  "group/message scroll-m-20 rounded-xl data-highlight:animate-flash data-highlight:outline-6 data-highlight:outline-transparent";
/** Shown on hover, and always under the latest reply, under one that is read aloud, and on touch screens. */
const actions =
  "flex flex-wrap items-center gap-1 opacity-0 transition-opacity duration-[140ms] group-focus-within/message:opacity-100 group-hover/message:opacity-100 has-data-reading:opacity-100 [@media(hover:none)]:opacity-100";
const footer = "-mt-0.5 flex min-h-[30px] flex-wrap items-center gap-x-2";
/** When it was sent. The whole date is there when one points at it. */
const Sent = ({ at }: { at: string }) => (
  <time dateTime={at} title={wholeDate(at)} className="text-xs text-faint tabular-nums">
    {moment(at)}
  </time>
);
const smallIcon = "size-[30px] max-sm:size-[30px] [&_svg]:size-[15px]!";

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

/** Chips for the propositions a message was sent with. */
function Attached({ ids, known }: { ids: string[]; known?: { id: string; name: string; statement: string }[] }) {
  useApp((s) => s.cacheVersion);
  useApp((s) => s.index);
  useEffect(() => {
    if (!known) requestNodes(ids);
  }, [ids.join()]);
  return (
    <ul className="flex flex-wrap justify-end gap-1.5 [&_.fa-cite]:text-[13px]" aria-label="Attached propositions">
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

type SentWith = { message: LocalMessage; chatId?: string };
export function MessageDrawing({ message, chatId }: SentWith) {
  const { drawing } = partsOf(message.drawing);
  if (!drawing) return null;
  const { drawn } = message;
  return <SentDrawing drawing={drawing} sent={drawn} chatId={chatId} onContinue={drawing.scene ? () => void continueDrawing(chatId, drawing, drawn) : undefined} />;
}
export function MessagePlot({ message, chatId }: SentWith) {
  const { plot } = partsOf(message.drawing);
  if (!plot) return null;
  const { plotted: sent } = message;
  return <SentDrawing drawing={plot} sent={sent} chatId={chatId} onContinue={plot.scene ? () => void continuePlot(chatId, plot, { sent }) : undefined} />;
}

export function Message({
  message,
  session,
  highlight,
  latest,
  answering,
  taught,
  children,
}: {
  message: LocalMessage;
  session: Session;
  highlight?: boolean;
  /** The last message in the chat: only its reply can be retried. */
  latest?: boolean;
  /** The message answers a question or was only spoken: no text to edit. */
  answering?: boolean;
  /** The languages its chat teaches, "vi" or "vi es". */
  taught?: string;
  /** Extra content under an assistant reply's text: a question card, a map. */
  children?: ReactNode;
}) {
  const [copied, copy] = useCopy();
  /** The person's own model, in the app on their computer. */
  const mine = message.role === "assistant" && message.model ? ownModel(message.model) : undefined;
  const streaming = message.state === "streaming";
  const { messages } = session.view;
  const cites = message.role === "assistant" && message.text.includes("[[w_");
  // For citations of what an earlier reply listed.
  const earlier = useMemo(() => (cites ? messages.flatMap((m) => (m.id === message.id ? [] : (m.sources ?? []))) : undefined), [cites, messages.length]);
  if (message.role === "user")
    return (
      <article className={cn(frame, "flex max-w-[min(85%,620px)] flex-col items-end gap-1.5 self-end max-sm:max-w-[90%]")} id={"m-" + message.id} aria-label="You" data-highlight={highlight || undefined}>
        {!!message.attachments?.length && <Attached ids={message.attachments} known={message.attached} />}
        {!!message.files?.length && <SentFiles files={message.files} chatId={session.view.chatId} className="justify-end" />}
        {(!!message.text.trim() || message.drawing) && (
          <div className="max-w-full overflow-hidden rounded-[20px_20px_6px_20px] bg-secondary text-[15px] leading-[1.55]">
            <MessageDrawing message={message} chatId={session.view.chatId} />
            <MessagePlot message={message} chatId={session.view.chatId} />
            {!!message.text.trim() && <div className="px-4 py-2.5 wrap-anywhere whitespace-pre-wrap">{message.text}</div>}
          </div>
        )}
        {!!message.spoken && <SaidAloud text={message.spoken} alone={!message.text.trim()} />}
        <div className={cn(footer, "justify-end")}>
          <div className={cn(actions, !(message.text || message.spoken) && "hidden")}>
            <Button
              variant="ghost"
              size="icon"
              className={smallIcon}
              aria-label="Copy message"
              title="Copy"
              onClick={() => copy(message.text.trim() ? message.text : (message.spoken ?? ""))}
            >
              {copied ? <Check /> : <Copy />}
            </Button>
          </div>
          <Sent at={message.at} />
        </div>
      </article>
    );
  const pages = message.pages ?? entriesOf(message.interactives);
  const thinking = streaming && !message.text && !pages.length && !message.diagrams?.length && !message.sketches?.length && !message.steps?.length && !message.calculator && !message.board && !message.question && !message.looking;
  return (
    <article
      className={cn(frame, "flex min-w-0 flex-col gap-2")}
      id={"m-" + message.id}
      aria-busy={streaming}
      aria-label="Reply"
      data-highlight={highlight || undefined}
    >
      {!!message.steps?.length && <Steps steps={message.steps} live={streaming && !message.text && !message.question && !message.looking} />}
      {thinking && (
        <p className="text-[15px] leading-[1.68]" role="status">
          <span className={shimmer}>{message.sketching ? `Drawing a ${message.sketching}…` : "Thinking…"}</span>
        </p>
      )}
      {message.board && <TaughtBoard board={message.board} chatId={session.view.chatId} />}
      {message.calculator && <Taught calculator={message.calculator} chatId={session.view.chatId} />}
      {(!!message.text || !!pages.length || !!message.diagrams?.length || !!message.sketches?.length) && (
        <ReplyWithPages text={message.text} entries={pages} diagrams={message.diagrams} sketches={message.sketches} streaming={streaming} session={session} markdown={(text, live) => <Markdown text={text} streaming={live} listed={message.sources} earlier={earlier} taught={taught} question={message.question} />} />
      )}
      {streaming && !!message.looking && <LookingUp question={message.looking} />}
      {!streaming && !!message.sources?.length && <Sources sources={message.sources} />}
      {message.state === "stopped" && <p className="text-[13px] text-faint">You stopped this reply.</p>}
      {message.state === "error" && (
        <div
          className="flex items-start gap-2.5 rounded-[12px] border border-danger/38 bg-danger/9 px-3.5 py-2.5 text-sm leading-normal"
          role="alert"
        >
          <AlertCircle className="mt-px size-[17px] text-danger" />
          <p>{message.error || "This reply couldn’t be finished."}</p>
        </div>
      )}
      {children}
      {/* Last, because it can come while a question above it is being answered. */}
      {!streaming && !!message.learning && <LanguageNews news={message.learning} />}
      {!streaming && <AddedToGraph message={message} session={session} />}
      {!streaming && (
        <div className={footer}>
          <div className={cn(actions, "-ml-[7px] empty:hidden group-last/message:opacity-100", message.state && "opacity-100")}>
            {latest && !!message.state && (
              <>
                <Button variant="chip" size="chip" onClick={() => session.retry(message.id)}>
                  <RotateCcw /> Retry
                </Button>
                {!answering && (
                  <Button variant="chip" size="chip" className="mr-1" onClick={() => session.edit(message.id)}>
                    <Pencil /> Edit message
                  </Button>
                )}
              </>
            )}
            {!!message.text && (
              <Button
                variant="ghost"
                size="icon"
                className={smallIcon}
                aria-label="Copy reply"
                title="Copy"
                onClick={() => copy(plain(withoutTokens(message.text, pages, message.diagrams, message.sketches), lookup, { listed: message.sources, earlier }))}
              >
                {copied ? <Check /> : <Copy />}
              </Button>
            )}
            <ReadAloud message={message} taught={taught} className={smallIcon} />
            {mine && !message.usd && (
              <small className="ml-1 text-xs text-faint">
                {mine.name} · {mine.price === "plan" ? "included in your plan" : mine.price === "free" ? "free" : "cost unknown"}
              </small>
            )}
            {message.usd !== undefined && message.usd > 0 && (
              <small className="ml-1 text-xs text-faint tabular-nums" title="Estimated cost of this reply">
                {message.model && modelName(message.model) ? modelName(message.model) + " · " : ""}${message.usd < 0.01 ? "<0.01" : message.usd.toFixed(2)}</small>
            )}
          </div>
          <Sent at={message.at} />
        </div>
      )}
    </article>
  );
}
