import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Popover } from "radix-ui";
import { ArrowUp, AtSign, Search, Square, X } from "lucide-react";
import { cloudAi } from "../cloudAi";
import { api, type Proposition } from "./api";
import type { Session, SessionView } from "./sessions";
import { failure, getApp, rememberAll, useApp } from "./store";
import { appendText, useDictation } from "./teacher/dictation";
import { MicButton, useVoiceBox, VoiceControls, VoiceNote, VoiceWords } from "./teacher/Voice";
import { Spinner } from "./ui";

const coarse = matchMedia("(pointer: coarse)");
/** Longest message the server accepts, in characters. */
const MAX_MESSAGE = 32_000;

export function Composer({
  session,
  view,
  placeholder,
  autoFocus,
}: {
  session: Session;
  view: SessionView;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  const disabled = !cloudAi || view.status === "loading";
  const dictation = useDictation({
    onText: (words) => session.setDraft(appendText(session.view.draft, words)),
    room: () => MAX_MESSAGE - session.view.draft.length,
  });
  const recording = dictation.active;
  const refocus = useVoiceBox(dictation, form, box, disabled);
  // Words still being recognised count: they're sent with the message.
  const canSend = !!(view.draft.trim() || dictation.words) && !view.busy && !disabled;
  // Grow with the text up to a limit, then scroll.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || recording) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + 2, Math.max(160, innerHeight * 0.4)) + "px";
  }, [view.draft, recording]);
  useEffect(() => {
    if (autoFocus && !coarse.matches) box.current?.focus();
  }, [autoFocus, session]);
  useEffect(() => {
    const focus = () => box.current?.focus();
    window.addEventListener("fillament:focus-composer", focus);
    return () => window.removeEventListener("fillament:focus-composer", focus);
  }, []);
  const send = () => {
    if (!canSend) return;
    const text = appendText(session.view.draft, dictation.take(), MAX_MESSAGE);
    // After a recording, useVoiceBox puts the focus back.
    if (session.send(text) && !recording) box.current?.focus();
  };
  return (
    <Popover.Root open={picking} onOpenChange={setPicking}>
      <VoiceNote dictation={dictation} refocus={refocus} />
      <Popover.Anchor asChild>
        <form
          ref={form}
          className="fa-composer"
          data-recording={recording || undefined}
          data-disabled={disabled || undefined}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          {!!view.attachments.length && (
            <ul className="fa-attached" aria-label="Attached propositions">
              {view.attachments.map((a) => (
                <li key={a.id} className="fa-attachment" title={a.statement}>
                  <span>{a.name}</span>
                  <button
                    type="button"
                    className="fa-icon-btn"
                    aria-label={"Remove " + a.name}
                    onClick={() => {
                      session.detach(a.id);
                      box.current?.focus();
                    }}
                  >
                    <X />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="fa-sr" htmlFor={"fa-box-" + session.uid}>
            Message
          </label>
          {recording && <VoiceWords dictation={dictation} text={view.draft} onEnter={send} />}
          <textarea
            id={"fa-box-" + session.uid}
            ref={box}
            hidden={recording}
            rows={1}
            value={view.draft}
            disabled={disabled}
            placeholder={cloudAi ? placeholder : "Chat isn’t available right now"}
            onChange={(e) => session.setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarse.matches) {
                e.preventDefault();
                send();
              } else if (e.key === "Escape" && view.busy) {
                e.preventDefault();
                session.stop();
              }
            }}
          />
          <div className="fa-composer-row voice-row">
            {recording ? (
              <VoiceControls dictation={dictation} />
            ) : (
              <>
                <Popover.Trigger asChild>
                  <button
                    type="button"
                    className="fa-composer-tool"
                    disabled={disabled || view.attachments.length >= 10}
                    aria-label="Attach propositions"
                    title="Attach propositions from your graph"
                  >
                    <AtSign />
                    <span>Attach</span>
                  </button>
                </Popover.Trigger>
                <i className="fa-grow" />
                <MicButton dictation={dictation} disabled={disabled} />
              </>
            )}
            {/* A stop square beside a recording would read as stopping that. */}
            {view.busy && !recording ? (
              <button type="button" className="fa-send" data-stop aria-label="Stop reply" title="Stop (Esc)" onClick={() => session.stop()}>
                <Square />
              </button>
            ) : (
              <button
                type="submit"
                className="fa-send"
                disabled={!canSend}
                aria-label="Send message"
                title={view.busy ? "You can send when the reply is finished" : recording ? "Send now (Enter)" : "Send (Enter)"}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </form>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          className="fa-popover fa-picker"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            box.current?.focus();
          }}
        >
          <Picker
            attached={view.attachments}
            onPick={(node) => {
              session.attach(node);
              setPicking(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Picker({ attached, onPick }: { attached: Proposition[]; onPick: (node: Proposition) => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Proposition[]>();
  const [status, setStatus] = useState<"idle" | "searching" | "error">("idle");
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const graph = useApp((s) => s.graph);
  const q = query.trim();
  useEffect(() => {
    setFound(undefined);
    if (!q) return setStatus("idle");
    setStatus("searching");
    let live = true;
    const t = setTimeout(() => {
      api.search(q, 8).then(
        (nodes) => {
          if (!live) return;
          rememberAll(nodes);
          setFound(nodes);
          setStatus("idle");
        },
        (e) => {
          if (!live) return;
          setError(failure(e, "Search isn’t available right now."));
          setStatus("error");
        },
      );
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  // Instant matches from the loaded graph fill in while the server searches.
  const results = useMemo(() => {
    const taken = new Set(attached.map((a) => a.id));
    const nodes = graph?.nodes || [];
    let local: Proposition[];
    if (!q) local = [...nodes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
    else {
      const needle = q.toLowerCase();
      local = nodes
        .filter((n) => n.name.toLowerCase().includes(needle) || n.statement.toLowerCase().includes(needle))
        .slice(0, 8);
    }
    const merged = [...(found || []), ...local];
    const seen = new Set<string>();
    return merged.filter((n) => !taken.has(n.id) && !seen.has(n.id) && seen.add(n.id)).slice(0, 8);
  }, [found, graph, q, attached]);
  useEffect(() => setActive(0), [results]);
  const pick = (n?: Proposition) => n && onPick(n);
  const empty = !getApp().graph?.nodes.length && !q;
  return (
    <>
      <div className="fa-picker-search">
        <Search aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={id + "-list"}
          aria-activedescendant={results.length ? id + "-" + active : undefined}
          aria-autocomplete="list"
          aria-label="Search propositions to attach"
          placeholder="Search your graph"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(results[active]);
            }
          }}
        />
        {status === "searching" && <Spinner />}
      </div>
      {!q && results.length > 0 && <p className="fa-picker-label">Recently added</p>}
      <ul className="fa-picker-list" role="listbox" id={id + "-list"} aria-label="Propositions">
        {results.map((n, i) => (
          <li
            key={n.id}
            id={id + "-" + i}
            role="option"
            aria-selected={i === active}
            onPointerMove={() => setActive(i)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(n)}
          >
            <strong>{n.name}</strong>
            <span>{n.statement}</span>
          </li>
        ))}
      </ul>
      {status === "error" && (
        <p className="fa-picker-note" role="alert">
          {error}
        </p>
      )}
      {q && status === "idle" && !results.length && (
        <p className="fa-picker-note" role="status">
          No propositions match “{q}”.
        </p>
      )}
      {empty && (
        <p className="fa-picker-note">Your graph is empty. It fills as you answer questions in chats and import files.</p>
      )}
      <p className="fa-picker-foot">Replies take attached propositions into account.</p>
    </>
  );
}

const resetDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(undefined, { month: "long", day: "numeric", timeZone: "UTC" });
};
export function UsageLine() {
  const usage = useApp((s) => s.usage);
  if (!usage) return <p className="fa-usage" aria-hidden="true">&nbsp;</p>;
  const { usd, budgetUsd } = usage.ai;
  const full = usd >= budgetUsd;
  return (
    <p className="fa-usage" data-level={full ? "full" : usd >= budgetUsd * 0.8 ? "high" : undefined}>
      ${usd.toFixed(2)} of ${budgetUsd.toFixed(2)} this month
      {full && <> · Limit reached until {resetDay(usage.month)}</>}
    </p>
  );
}
