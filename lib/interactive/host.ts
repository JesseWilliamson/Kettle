// The app's side of one page in its frame. Everything that comes from the
// frame is hostile: only four kinds of message count, each checked, small and
// limited in number, and a page that floods the app is dropped.
import { cleanState, dress, plainText } from "./dress";
import type { PageState } from "@/lib/schema/interactive";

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

  const stopWatching = keepFocus(frame, () => post({ k: "enter" }), () => fail("The page kept taking the focus."));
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

/** A page can take the focus while the person types in the app, and with it
    what they type. Nothing inside an inert frame can have the focus, so the
    frame is inert while one of the app's text fields has it, until they reach
    for the page. Where that fails (Chromium 138, Firefox), the focus is given
    back, a letter late, and a page that goes on taking it is dropped. The page
    itself is shown no key until they press on it or we say they tabbed in. */
function keepFocus(frame: HTMLIFrameElement, enter: () => void, drop: () => void) {
  const TEXT = "input,textarea,[contenteditable]";
  const touch = matchMedia("(pointer: coarse)").matches;
  let field: HTMLElement | null = null; // while the frame is held
  let timer = 0;
  let taken = 0;
  const free = () => {
    clearTimeout(timer);
    field = null;
    frame.inert = false;
  };
  const hold = (target: Element) => {
    clearTimeout(timer);
    field = target as HTMLElement;
    frame.inert = true;
    // A finger gives no warning before it taps, and an inert frame would miss
    // the tap, so there it is held only while keys are coming.
    if (touch) timer = window.setTimeout(free, 1000);
  };
  const focused = (e: FocusEvent) => {
    const target = e.target as HTMLElement;
    if (target === frame) return; // blur() decides
    if (!target.matches?.(TEXT)) free();
    else if (!touch) hold(target);
  };
  const key = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target === frame && field) {
      // Firefox: the page took the focus, and the letter came here.
      const to = field;
      e.preventDefault();
      giveBack();
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) document.execCommand("insertText", false, e.key);
      else if (e.key === "Backspace") document.execCommand("delete");
      return hold(to);
    }
    if (e.key !== "Tab" && target.matches?.(TEXT)) hold(target);
    else free();
  };
  // Moving the pointer onto the page means they may be about to click it.
  const pointer = (e: PointerEvent) => {
    const box = frame.getBoundingClientRect();
    if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) return;
    free();
  };
  let inside = false;
  const giveBack = () => {
    const now = document.activeElement === frame;
    if (now && !inside && !field) enter();
    inside = now;
    if (!field || !now) return;
    field.focus({ preventScroll: true });
    if (++taken >= 2) drop();
  };
  const blur = () => setTimeout(giveBack);
  // Firefox doesn't always tell the window that a frame took the focus.
  const look = setInterval(giveBack, 30);
  if (!touch && document.activeElement?.matches(TEXT)) hold(document.activeElement);
  addEventListener("focusin", focused);
  addEventListener("keydown", key, true);
  addEventListener("pointermove", pointer, true);
  addEventListener("pointerdown", pointer, true);
  addEventListener("blur", blur);
  return () => {
    free();
    clearInterval(look);
    removeEventListener("focusin", focused);
    removeEventListener("keydown", key, true);
    removeEventListener("pointermove", pointer, true);
    removeEventListener("pointerdown", pointer, true);
    removeEventListener("blur", blur);
  };
}
