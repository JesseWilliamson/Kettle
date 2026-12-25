// The app's side of one page in its frame. Everything that comes from the
// frame is hostile: only four kinds of message count, each checked, small and
// limited in number, and a page that floods the app is dropped.
import { cleanState, dress, plainText } from "../dress.ts";
import type { PageState } from "../types.ts";

export type Look = { theme: "dark" | "light"; brand?: string };
export type HostEvents = {
  onReady(): void;
  onState(state: PageState): void;
  onHeight(height: number): void;
  /** The page is no use any more: show the message in its place. */
  onError(message: string): void;
};
const MAX_MESSAGE = 4096;
/** Messages handled per second, and the number at which a page is dropped. */
const SLOW = 40;
const FLOOD = 400;
const LOAD_MS = 15_000;
const READY_MS = 8000;

export function openPage(frame: HTMLIFrameElement, page: { html: string; loaderUrl: string; look: Look; state?: PageState }, events: HostEvents) {
  let { look } = page;
  let stage: "loading" | "starting" | "ready" | "closed" = "loading";
  let second = 0;
  let count = 0;
  let timer = window.setTimeout(() => fail("The page couldn’t be loaded."), LOAD_MS);
  const post = (message: object) => frame.contentWindow?.postMessage(JSON.stringify(message), "*");

  function close() {
    stage = "closed";
    clearTimeout(timer);
    removeEventListener("message", hear);
    frame.removeEventListener("load", loaded);
    stopWatching();
  }
  function fail(message: string) {
    if (stage === "closed") return;
    close();
    frame.src = "about:blank";
    events.onError(message);
  }
  function hear(e: MessageEvent) {
    // A sandboxed page's origin is always "null", so only the window it came
    // from says who sent this.
    if (e.source !== frame.contentWindow || !e.source) return;
    const now = performance.now();
    if (now - second > 1000) {
      second = now;
      count = 0;
    }
    if (++count > FLOOD) return fail("The page kept interrupting the app.");
    if (count > SLOW || typeof e.data !== "string" || e.data.length > MAX_MESSAGE) return;
    let message: any;
    try {
      message = JSON.parse(e.data);
    } catch {
      return;
    }
    switch (message?.k) {
      case "waiting":
        // Asked again, the frame has gone back to the loader by itself.
        if (stage !== "loading") return fail("The page left by itself.");
        stage = "starting";
        clearTimeout(timer);
        timer = window.setTimeout(() => fail("The page didn’t start."), READY_MS);
        frame.contentWindow!.postMessage({ html: dress(page.html, look) }, "*");
        break;
      case "ready":
        if (stage !== "starting") return;
        stage = "ready";
        clearTimeout(timer);
        if (page.state && Object.keys(page.state).length) post({ k: "set", values: page.state });
        events.onReady();
        break;
      case "state":
        if (stage === "ready") events.onState(cleanState(message.state));
        break;
      case "height":
        if (typeof message.height === "number" && Number.isFinite(message.height)) events.onHeight(Math.round(Math.max(120, Math.min(900, message.height))));
        break;
      case "error":
        if (stage !== "loading") fail(plainText(String(message.message ?? ""), 200) || "The page stopped working.");
        break;
    }
  }
  // Once it is running, another load means it navigated.
  let since = 0;
  function loaded() {
    if (stage === "ready" && performance.now() - since > 1500) fail("The page left by itself.");
    if (stage !== "ready") since = performance.now();
  }

  const stopWatching = keepFocus(frame);
  addEventListener("message", hear);
  frame.addEventListener("load", loaded);
  frame.src = page.loaderUrl;
  return {
    setLook(next: Look) {
      look = next;
      if (stage === "ready") post({ k: "theme", ...next });
    },
    close,
  };
}

/** A page can take the focus while the person types elsewhere, and with it
    what they type. Give it back when that happens. */
function keepFocus(frame: HTMLIFrameElement) {
  let typed: { at: number; in: HTMLElement } | null = null;
  const key = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    typed = e.key !== "Tab" && target.matches?.("input,textarea,[contenteditable]") ? { at: performance.now(), in: target } : null;
  };
  const pressed = () => (typed = null);
  const blur = () => {
    const back = typed && performance.now() - typed.at < 1500 ? typed.in : null;
    if (back) setTimeout(() => document.activeElement === frame && back.focus({ preventScroll: true }));
  };
  // Moving the pointer onto the page means they may be about to click it.
  frame.addEventListener("pointerenter", pressed);
  addEventListener("keydown", key, true);
  addEventListener("pointerdown", pressed, true);
  addEventListener("blur", blur);
  return () => {
    frame.removeEventListener("pointerenter", pressed);
    removeEventListener("keydown", key, true);
    removeEventListener("pointerdown", pressed, true);
    removeEventListener("blur", blur);
  };
}
