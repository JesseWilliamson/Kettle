// Pronunciada, off the page: a recording takes it about a second, and its memory
// goes when the worker does. It does one thing at a time; ear.ts waits its turn.
// It has a content security policy of its own, see proxy.ts.
import { createScorer, type Scorer, type SentenceScore } from "pronunciada";
import type { SpeechFiles, Target } from "./judged";
import { filesAt, forget, Unreachable } from "./keep";

export type ToEar = { load: { lang: string; files: SpeechFiles } } | { samples: Float32Array; target: Target };
export type FromEar = { loaded: number; bytes: number } | { done: SentenceScore | null } | { why: "offline" | "browser" | "other"; reason: string };

const scope = self as unknown as {
  addEventListener(type: "message", fn: (e: MessageEvent<ToEar>) => void): void;
  postMessage(message: FromEar): void;
};
let scorer: Scorer | undefined;

async function load({ lang, files }: { lang: string; files: SpeechFiles }) {
  // Two at once would take twice the memory.
  scorer?.free();
  scorer = undefined;
  const addresses = [files.model, files.language];
  const [model, bundle] = await filesAt(addresses, (loaded, bytes) => scope.postMessage({ loaded, bytes }));
  try {
    scorer = await createScorer({ lang, model, bundle });
  } catch (e) {
    // Damaged ones would fail for ever.
    if (/could not load the model/.test(String(e))) await forget(addresses);
    throw e;
  }
}
/** Pronunciada wraps what went wrong in words of its own. */
function whyOf(e: unknown) {
  if (e instanceof Unreachable || /NetworkError|Failed to (load|fetch)/.test(String(e))) return "offline";
  // This browser has no WebAssembly, or lacks a part of it.
  return /CompileError|LinkError|WebAssembly/.test(String(e)) ? "browser" : "other";
}

scope.addEventListener("message", async ({ data }) => {
  try {
    if ("load" in data) await load(data.load);
    scope.postMessage({ done: "load" in data ? null : scorer!.score(data.samples, data.target) });
  } catch (e) {
    scope.postMessage({ why: whyOf(e), reason: String(e) });
  }
});
