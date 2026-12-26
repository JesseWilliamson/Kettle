"use client";

// A reply with interactive pages in it (cloud/INTERACTIVE.md).
import { memo, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Maximize2, Minimize2, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { KeepsEnd } from "@/components/keeps-end";
import { Button } from "@/components/ui/button";
import { interactiveUrl } from "@/lib/account";
import { api } from "@/lib/api";
import { resolvedTheme, useAppearance } from "@/lib/appearance";
import { openPage } from "@/lib/interactive/host";
import { split, type Entry } from "@/lib/interactive/split";
import { clearSuspect, isSuspect, noteRunning } from "@/lib/interactive/suspects";
import { noteUse } from "@/lib/interactive/used";
import { REASONS, type PageState, type PublicInteractive, type Reason, type Vote } from "@/lib/schema/interactive";
import { useSession, type Session } from "@/lib/sessions";
import "./interactive.css";

/** The reply's text as Markdown, with its pages between the pieces. */
export function ReplyWithPages({ text, entries, streaming, session, markdown }: { text: string; entries: Entry[]; streaming: boolean; session: Session; markdown: (text: string, streaming: boolean) => ReactNode }) {
  const pieces = split(text, interactiveUrl ? entries : [], streaming);
  const last = pieces.findLast((p) => p.type === "text");
  return pieces.map((p) =>
    p.type === "text" ? (
      <div key={p.key}>{markdown(p.text, streaming && p === last)}</div>
    ) : p.entry.state === "ready" && p.entry.version ? (
      <KeepsEnd key={p.key}>
        <Page id={p.entry.id} version={p.entry.version} title={p.entry.title} session={session} />
      </KeepsEnd>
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
        The interactive page couldn’t be made.
      </p>
    );
  return (
    <div className="ia-card ia-making" role="status">
      <strong>{entry.title}</strong>
      <span className="ia-stage">{STAGES[entry.state]}…</span>
    </div>
  );
}

const Page = memo(function Page({ id, version, title, session }: { id: string; version: number; title: string; session: Session }) {
  const { accent: brand, ...appearance } = useAppearance();
  const theme = resolvedTheme({ accent: brand, ...appearance });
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
    const watch = new IntersectionObserver((seen) => seen.some((s) => s.isIntersecting) && (setNear(true), watch.disconnect()), { root: card.current!.closest("[data-scroller]"), rootMargin: "500px" });
    watch.observe(card.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => setHeld(isSuspect(key)), [key]);
  const fetchPage = () => {
    setError(undefined);
    api.interactive({ id, version }).then(setPage, () => setError({ message: "This page couldn’t be loaded.", load: true }));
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
      if (unsaved) api.saveInteractive({ id, version }, unsaved).catch(() => {});
      unsaved = undefined;
    };
    let state: PageState = {};
    let heard = 0;
    const stored = run || !page.state ? undefined : JSON.stringify(page.state);
    host.current = openPage(frame.current!, { html: page.html, loaderUrl: interactiveUrl, look: { theme, brand }, state: run ? undefined : page.state }, {
      onReady: () => setReady(true),
      onHeight: setHeight,
      onState({ playing: _playing, ...next }) {
        state = next;
        const text = JSON.stringify(next);
        // First how the page starts, then how it was left: neither is something
        // the person did now.
        heard++;
        if (before !== undefined && before !== text && !(heard === 2 && text === stored)) {
          if (session.view.chatId) noteUse(session.view.chatId, { id, version }, next);
          unsaved = next;
          clearTimeout(save);
          save = window.setTimeout(store, 1500);
        }
        before = text;
      },
      onError(message) {
        if (session.view.chatId) noteUse(session.view.chatId, { id, version }, state, message);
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
  useEffect(() => host.current?.setLook({ theme, brand }), [theme, brand]);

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
  // Without full screen (an iPhone), the top layer: nothing in the app is over
  // that, whatever stacks around the reply.
  useLayoutEffect(() => {
    const el = card.current!;
    if (full !== "window" || !el.showPopover) return;
    el.popover = "manual";
    el.showPopover();
    return () => el.removeAttribute("popover");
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
    void api.saveInteractive({ id, version }, {}).catch(() => {});
  };

  return (
    <figure className="ia-card" ref={card} aria-label={title} data-full={full === "no" ? undefined : full}>
      <figcaption className="ia-head">
        <strong>{title}</strong>
        {page && !held && !error?.load && (
          <Button variant="ghost" size="sm" onClick={restart}>
            <RotateCcw aria-hidden /> <span>Reset</span>
          </Button>
        )}
        {ready && (
          <Button variant="ghost" size="sm" onClick={toggleFull}>
            {full === "no" ? <Maximize2 aria-hidden /> : <Minimize2 aria-hidden />} <span>{full === "no" ? "Full screen" : "Exit full screen"}</span>
          </Button>
        )}
      </figcaption>
      {held ? (
        <div className="ia-note">
          <p>This page was open when Fillament stopped responding. It may happen again.</p>
          <Button variant="outline" size="sm"
           
            onClick={() => {
              clearSuspect(key);
              setHeld(false);
            }}
          >
            Open it anyway
          </Button>
        </div>
      ) : error ? (
        <div className="ia-note" role="alert">
          <p>{error.load ? error.message : "This page stopped working."}</p>
          {error.load ? (
            <Button variant="outline" size="sm" onClick={fetchPage}>
              Try again
            </Button>
          ) : (
            <Fix title={title} session={session} />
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

function Fix({ title, session }: { title: string; session: Session }) {
  const { busy } = useSession(session);
  return (
    <Button variant="outline" size="sm" disabled={busy} onClick={() => session.ask(`“${title}” stopped working. Please fix it.`)}>
      Fix this
    </Button>
  );
}

function Feedback({ page, vote: stored }: { page: { id: string; version: number }; vote: Vote }) {
  const [vote, setVote] = useState(stored);
  const [reason, setReason] = useState<Reason>();
  const say = (next: Vote, why?: Reason) => {
    const before = [vote, reason] as const;
    setVote(next);
    setReason(why);
    api.rateInteractive(page, next, why).catch(() => {
      setVote(before[0]);
      setReason(before[1]);
    });
  };
  const id = useId();
  return (
    <div className="ia-foot">
      <Button variant="ghost" size="icon" className="ia-press" aria-label="Helpful" title="Helpful" aria-pressed={vote === 1} onClick={() => say(vote === 1 ? 0 : 1)}>
        <ThumbsUp aria-hidden />
      </Button>
      <Button variant="ghost" size="icon" className="ia-press" aria-label="Not helpful" title="Not helpful" aria-pressed={vote === -1} onClick={() => say(vote === -1 ? 0 : -1)}>
        <ThumbsDown aria-hidden />
      </Button>
      {vote === -1 && (
        <div className="ia-why" role="group" aria-labelledby={id}>
          <span id={id}>What was wrong?</span>
          {REASONS.map((r) => (
            <Button variant="ghost" size="sm" className="ia-press" key={r} aria-pressed={reason === r} onClick={() => say(-1, reason === r ? undefined : r)}>
              {r[0].toUpperCase() + r.slice(1)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
