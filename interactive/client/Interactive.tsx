// A reply with interactive pages in it: Markdown pieces and pages as keyed
// siblings, the card a page is shown in, and what stands in for it while it is
// made or when it doesn't work.
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { REASONS, type PageState, type PublicInteractive, type Reason, type Vote } from "../types.ts";
import { openPage, type Look } from "./host.ts";
import { split, type Entry } from "./split.ts";
import { clearSuspect, isSuspect, noteRunning } from "./suspects.ts";
import { noteUse } from "./used.ts";

type Ref = { id: string; version: number };
/** What the app gives these components. */
export type InteractiveApp = {
  chatId?: string;
  loaderUrl: string;
  look: Look;
  get(page: Ref): Promise<PublicInteractive>;
  saveState(page: Ref, state: PageState): Promise<unknown>;
  feedback(page: Ref, vote: Vote, reason?: Reason): Promise<unknown>;
  /** Sends a normal chat message. Absent while a reply is running. */
  send?: (text: string) => void;
};
export const InteractiveContext = createContext<InteractiveApp | null>(null);

export function ReplyWithPages({ text, entries, streaming, markdown }: { text: string; entries: Entry[]; streaming: boolean; markdown: (text: string, streaming: boolean) => ReactNode }) {
  const pieces = split(text, entries, streaming);
  const last = pieces.findLast((p) => p.type === "text");
  return pieces.map((p) =>
    p.type === "text" ? (
      <div key={p.key}>{markdown(p.text, streaming && p === last)}</div>
    ) : p.entry.state === "ready" && p.entry.version ? (
      <Page key={p.key} id={p.entry.id} version={p.entry.version} title={p.entry.title} />
    ) : (
      <Making key={p.key} entry={p.entry} />
    ),
  );
}

const STAGES = { building: "Building an interactive page", checking: "Trying it out", repairing: "Fixing what didn’t work", ready: "Ready" };
function Making({ entry }: { entry: Entry }) {
  if (entry.state === "failed")
    return (
      <p className="ia-gone" role="status">
        This idea works better without an interactive page.
      </p>
    );
  return (
    <div className="ia-card ia-making" role="status">
      <strong>{entry.title}</strong>
      <span className="ia-stage">{STAGES[entry.state]}…</span>
    </div>
  );
}

const Page = memo(function Page({ id, version, title }: { id: string; version: number; title: string }) {
  const app = useContext(InteractiveContext)!;
  const latest = useRef(app);
  latest.current = app;
  const key = id + "@" + version;
  const card = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const host = useRef<ReturnType<typeof openPage>>(null);
  const [near, setNear] = useState(false);
  const [held, setHeld] = useState(false);
  const [page, setPage] = useState<PublicInteractive>();
  const [run, setRun] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<{ message: string; load?: boolean }>();
  const [height, setHeight] = useState(320);
  const [full, setFull] = useState<"no" | "screen" | "window">("no");

  // Only pages near the screen are loaded; once loaded they stay.
  useEffect(() => {
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && (setNear(true), watch.disconnect()), { rootMargin: "500px" });
    watch.observe(card.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => setHeld(isSuspect(key)), [key]);
  const fetchPage = () => {
    setError(undefined);
    latest.current.get({ id, version }).then(setPage, () => setError({ message: "This page couldn’t be loaded.", load: true }));
  };
  useEffect(() => {
    if (near && !held && !page) fetchPage();
  }, [near, held]);

  useEffect(() => {
    if (!page || error || held) return;
    const done = noteRunning(key);
    let before: string | undefined;
    let save = 0;
    let unsaved: PageState | undefined;
    const store = () => {
      clearTimeout(save);
      if (unsaved) latest.current.saveState({ id, version }, unsaved).catch(() => {});
      unsaved = undefined;
    };
    const { chatId, loaderUrl, look } = latest.current;
    let state: PageState = {};
    host.current = openPage(frame.current!, { html: page.html, loaderUrl, look, state: run ? undefined : page.state }, {
      onReady: () => setReady(true),
      onHeight: setHeight,
      onState({ playing: _playing, ...next }) {
        state = next;
        const text = JSON.stringify(next);
        // The first is how the page starts, not something the person did.
        if (before !== undefined && before !== text) {
          if (chatId) noteUse(chatId, { id, version }, next);
          unsaved = next;
          clearTimeout(save);
          save = window.setTimeout(store, 1500);
        }
        before = text;
      },
      onError(message) {
        if (chatId) noteUse(chatId, { id, version }, state, message);
        setReady(false);
        setError({ message });
      },
    });
    return () => {
      host.current?.close();
      store();
      done();
    };
  }, [page, run, held, !error]);
  useEffect(() => host.current?.setLook(app.look), [app.look.theme, app.look.brand]);

  useEffect(() => {
    if (full === "no") return;
    const change = () => !document.fullscreenElement && setFull("no");
    const key = (e: KeyboardEvent) => e.key === "Escape" && setFull("no");
    if (full === "screen") document.addEventListener("fullscreenchange", change);
    else addEventListener("keydown", key);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      removeEventListener("keydown", key);
    };
  }, [full]);
  // The frame must stay where it is in the document: moving it reloads it.
  const toggleFull = () => {
    if (full !== "no") {
      if (full === "screen") void document.exitFullscreen();
      return setFull("no");
    }
    if (!card.current?.requestFullscreen) return setFull("window");
    card.current.requestFullscreen().then(() => setFull("screen"), () => setFull("window"));
  };
  const restart = () => {
    setReady(false);
    setError(undefined);
    setRun((n) => n + 1);
    void app.saveState({ id, version }, {}).catch(() => {});
  };

  return (
    <figure className="ia-card" ref={card} aria-label={title} data-full={full === "no" ? undefined : full}>
      <figcaption className="ia-head">
        <strong>{title}</strong>
        {page && !held && !error?.load && (
          <button type="button" className="ia-btn" onClick={restart}>
            <RotateCcw aria-hidden /> <span>Reset</span>
          </button>
        )}
        {ready && (
          <button type="button" className="ia-btn" onClick={toggleFull}>
            {full === "no" ? <Maximize2 aria-hidden /> : <Minimize2 aria-hidden />} <span>{full === "no" ? "Full screen" : "Exit full screen"}</span>
          </button>
        )}
      </figcaption>
      {held ? (
        <div className="ia-note">
          <p>This page was open when Fillament stopped responding. It may happen again.</p>
          <button
            type="button"
            className="ia-btn ia-solid"
            onClick={() => {
              clearSuspect(key);
              setHeld(false);
            }}
          >
            Open it anyway
          </button>
        </div>
      ) : error ? (
        <div className="ia-note" role="alert">
          <p>{error.load ? error.message : "This page stopped working."}</p>
          {error.load ? (
            <button type="button" className="ia-btn ia-solid" onClick={fetchPage}>
              Try again
            </button>
          ) : (
            <button type="button" className="ia-btn ia-solid" disabled={!app.send} onClick={() => app.send?.(`“${title}” stopped working. Please fix it.`)}>
              Fix this
            </button>
          )}
        </div>
      ) : (
        <div className="ia-frame" style={{ height }} data-ready={ready || undefined}>
          {!ready && (
            <span className="ia-stage" role="status">
              Loading…
            </span>
          )}
          {page && <iframe key={run} ref={frame} title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" />}
        </div>
      )}
      {(ready || (error && !error.load)) && <Feedback key={key} page={{ id, version }} vote={page?.vote ?? 0} />}
    </figure>
  );
});

function Feedback({ page, vote: stored }: { page: Ref; vote: Vote }) {
  const app = useContext(InteractiveContext)!;
  const [vote, setVote] = useState(stored);
  const [reason, setReason] = useState<Reason>();
  const say = (next: Vote, why?: Reason) => {
    const before = [vote, reason] as const;
    setVote(next);
    setReason(why);
    app.feedback(page, next, why).catch(() => {
      setVote(before[0]);
      setReason(before[1]);
    });
  };
  const id = useMemo(() => "ia-why-" + page.id + page.version, [page.id, page.version]);
  return (
    <div className="ia-foot">
      <button type="button" className="ia-btn ia-icon" aria-label="Helpful" title="Helpful" aria-pressed={vote === 1} onClick={() => say(vote === 1 ? 0 : 1)}>
        <ThumbsUp aria-hidden />
      </button>
      <button type="button" className="ia-btn ia-icon" aria-label="Not helpful" title="Not helpful" aria-pressed={vote === -1} onClick={() => say(vote === -1 ? 0 : -1)}>
        <ThumbsDown aria-hidden />
      </button>
      {vote === -1 && (
        <div className="ia-why" role="group" aria-labelledby={id}>
          <span id={id}>What was wrong?</span>
          {REASONS.map((r) => (
            <button key={r} type="button" className="ia-btn" aria-pressed={reason === r} onClick={() => say(-1, reason === r ? undefined : r)}>
              {r[0].toUpperCase() + r.slice(1)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
