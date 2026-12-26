// Small decisions about words that were heard.
import { sayNumbers } from "./numbers";

/** Puts dictated words where the caret is, or in place of what is selected. */
export function insert(text: string, start: number, end: number, said: string) {
  const add = said.trim();
  if (!add) return { text, caret: end };
  const [before, after] = [text.slice(0, start), text.slice(end)];
  const head = before + (before && !/[\s([{“"'‘]$/.test(before) ? " " : "") + add;
  return { text: head + (after && !/^[\s.,;:!?)\]}”"'’]/.test(after) ? " " : "") + after, caret: head.length };
}

/** Whether someone who paused here is probably still thinking. */
export function unfinished(text: string) {
  const end = text.trim().toLowerCase().replace(/[.\s]+$/, (dots) => (/\.\.|…/.test(dots) ? "…" : ""));
  if (!end) return false;
  if (/[,…:;–—-]$/.test(end)) return true;
  if (/\b(think|guess|suppose|hope|and|or) so$/.test(end)) return false;
  return /(^|\s)(and|but|or|so|because|if|when|then|the|a|an|of|to|is|are|with|which|by|from|um+|uh+|er+m?|hm+|well|like|maybe|let me think|let me see|let's see|wait|plus|minus|equals)$/.test(end);
}

const plain = (text: string) => sayNumbers(text).toLowerCase().replace(/-/g, " ").replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
/** Whether what was heard is the page's own voice, coming back through the
    microphone: most of its pairs of words were just read aloud. */
export function isEcho(heard: string, read: string) {
  const a = plain(heard);
  // One or two words are more likely "stop" or "wait, what".
  if (a.length < 3) return false;
  const b = plain(read);
  const pairs = new Set(b.map((word, i) => word + " " + b[i + 1]));
  const same = a.slice(1).filter((word, i) => pairs.has(a[i] + " " + word)).length;
  return same / (a.length - 1) >= 0.7;
}
