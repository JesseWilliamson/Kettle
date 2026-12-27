// From a PDF to text that can be imported: opening it, finding out what of it
// is here already, taking the text out in the browser, and having the pages
// written down whose text says too little (lib/server/page-reader.ts).
import { api, ApiError, importLimit, type Source } from "@/lib/api";
import { dropPages, keepPage, keptPage } from "./kept";
import type { RawPage } from "./layout";
import { openPdf, PdfError, type Pdf } from "./open";
import { joinPages, pagesOf } from "./pages";
import { ask, usePdf } from "./status";
import { textOf, type Chapter, type PageText } from "./text";

/** Pages that are written down at the same time. */
const AT_ONCE = 3;
/** The longer side of a page's picture. Small letters stay readable at about 170 dots an inch. */
const SIDE = 1960;
const SAMPLE = 6;
/** Letters on a page nobody has counted, such as one that is only a picture. */
const USUAL = 2500;

export type Plan = {
  /** Where it goes: the place it has already, when it is here under another name. */
  path: string;
  hash: string;
  pages: number;
  /** Pages of an earlier import of the same file. */
  have: { page: number; text: string; fromPicture: boolean }[];
  /** Those of them whose formulas or pictures are missing. */
  lost: number[];
  /** Pages to read now. */
  todo: number[];
  outline: Chapter[];
  password?: string;
  /** What a page holds on average, by a few of them. */
  sample: { chars: number; pictures: number };
};

const nameOf = (path: string) => path.split("/").at(-1)!;
const doing = (path: string, doing: string) => usePdf.setState({ reading: { name: nameOf(path), doing } });

async function hashOf(bytes: Uint8Array) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Opens the file, asking for its password as often as it takes. Null when the person gives up. */
async function unlock(bytes: Uint8Array, path: string, signal: AbortSignal, known?: string): Promise<{ pdf: Pdf; password?: string } | null> {
  let password = known;
  for (;;) {
    try {
      return { pdf: await openPdf(bytes, password), password };
    } catch (e) {
      if (!(e instanceof PdfError) || (e.kind !== "password" && e.kind !== "wrong-password")) throw e;
      const given = await ask<string>((answer) => ({ kind: "password", name: nameOf(path), wrong: e.kind === "wrong-password", answer }), signal);
      if (given === null) return null;
      password = given;
    }
  }
}
/** A page's letters. One that can't be read doesn't stop the others: its picture may do. */
const lettersOf = (pdf: Pdf, page: number): Promise<RawPage> => pdf.read(page).catch(() => ({ page, width: 1, height: 1, runs: [], images: [{ x: 0, y: 0, width: 1, height: 1 }], outlines: 0, paths: 0, hidden: 0 }));

/** Looks at a file without reading it all. Null when it stays closed. */
export async function look(bytes: Uint8Array, path: string, sources: Source[], signal: AbortSignal, askFrom: number): Promise<Plan | null> {
  doing(path, "opening");
  const hash = await hashOf(bytes);
  const open = await unlock(bytes, path, signal);
  if (!open) return null;
  const { pdf, password } = open;
  try {
    // "paper (1).pdf" is the same paper.
    const same = sources.filter((s) => s.pdf?.hash === hash);
    const here = same.find((s) => s.path === path) ?? same[0];
    const lost = here?.pdf?.lost ?? [];
    const text = here ? await api.sourceText(here.id).catch(missing) : "";
    const have = pagesOf(text)
      .map((p) => ({ page: p.page, fromPicture: p.fromPicture, text: text.slice(p.start, p.end).trim() }));
    const known = new Set(have.map((p) => p.page));
    const todo = Array.from({ length: pdf.pages }, (_, i) => i + 1).filter((n) => !known.has(n) || lost.includes(n));
    let sample = { chars: USUAL, pictures: 0 };
    let outline: Chapter[] = [];
    if (todo.length > askFrom) {
      outline = await pdf.outline();
      const some: RawPage[] = [];
      for (let i = 0; i < SAMPLE; i++) some.push(await lettersOf(pdf, todo[Math.floor(((i + 0.5) / SAMPLE) * todo.length)]));
      const read = textOf(some);
      sample = {
        chars: read.reduce((n, p) => n + (p.why === "scan" || p.why === "unreadable" ? USUAL : p.text.length), 0) / read.length,
        pictures: read.filter((p) => p.why).length / read.length,
      };
    }
    return { path: here?.path ?? path, hash, pages: pdf.pages, have, lost, todo, outline, password, sample };
  } finally {
    pdf.close();
  }
}

/** A text that is gone is read again; one that can't be reached now is no reason to. */
function missing(e: unknown) {
  if (e instanceof ApiError && e.status === 404) return "";
  throw e;
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
/** Whether what was written down is this page: most of the file's own words are in it. */
export function faithful(written: string, letters: string) {
  const [own, there] = [[...words(letters)], words(written)];
  return own.length < 20 || own.filter((w) => there.has(w)).length >= 0.6 * own.length;
}
async function writeDown(pdf: Pdf, page: PageText, signal: AbortSignal): Promise<string> {
  const picture = await base64(await pdf.picture(page.page, SIDE));
  // The letters of a scan are a machine's guess, and nonsense helps nobody.
  const letters = page.why === "scan" || page.why === "unreadable" ? "" : page.text;
  let written = "";
  // Half a page would look like a whole one, so a page that takes too long fails.
  for (let rounds = 0, done = false; !done; rounds++) {
    if (rounds === 5) throw Error("This page takes too long.");
    const part = await again(() => api.readPage({ picture, ...(letters ? { letters } : {}), ...(written ? { written } : {}) }, signal), signal);
    written += part.text;
    done = part.done;
  }
  if (!faithful(written, letters)) throw Error("Something else was written down than the page says.");
  return written.trim();
}
/** Once more for what may pass by itself: a server that is busy, a connection that is gone. */
async function again<T>(run: () => Promise<T>, signal: AbortSignal): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (signal.aborted || !(e instanceof ApiError) || (e.status !== 0 && e.status < 500)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    signal.throwIfAborted();
    return run();
  }
}

export type Taken = { path: string; text: string; pdf: NonNullable<Source["pdf"]>; /** What didn't go as it should. */ note?: string };
/** The text of the planned pages with those from before. `show` says how far it is. */
export async function take(bytes: Uint8Array, plan: Plan, signal: AbortSignal, show: (progress: string, part: number) => void): Promise<Taken> {
  const { hash, todo, path } = plan;
  const have = plan.have.filter((p) => !todo.includes(p.page));
  /** `short` is for the sidebar, which has room for some twenty letters. */
  const say = (short: string, part: number, what = short[0].toUpperCase() + short.slice(1)) => {
    doing(path, short);
    show(what, part);
  };
  const pdf = await openPdf(bytes, plan.password);
  try {
    const raw: RawPage[] = [];
    for (const [i, n] of todo.entries()) {
      signal.throwIfAborted();
      say(`page ${i + 1} of ${todo.length}`, (0.3 * i) / todo.length);
      raw.push(await lettersOf(pdf, n));
    }
    const pages = textOf(raw, plan.outline.length ? plan.outline : await pdf.outline());
    const pictured = pages.filter((p) => p.why);
    const written = new Map<number, string>();
    const lost: number[] = [];
    const missing = () => [...plan.lost.filter((n) => !todo.includes(n)), ...lost].sort((a, b) => a - b);
    let stop: unknown;
    let started = 0;
    const tell = () => {
      const over = written.size + lost.length;
      const count = `${Math.min(over + 1, pictured.length)} of ${pictured.length}`;
      say("writing down " + count, 0.3 + (0.7 * over) / pictured.length, "Formulas and pictures, " + count);
    };
    const work = async () => {
      for (let page = pictured[started++]; page && !stop; page = pictured[started++]) {
        signal.throwIfAborted();
        tell();
        try {
          const text = (await keptPage(hash, page.page)) ?? (await writeDown(pdf, page, signal));
          written.set(page.page, text);
          void keepPage(hash, page.page, text);
        } catch (e) {
          if (signal.aborted) throw e;
          // Without a connection there is no import either; it goes on when there is one.
          if (e instanceof ApiError && (e.status === 0 || e.status === 401)) throw e;
          if (e instanceof ApiError && e.status === 429) stop = e;
          lost.push(page.page);
        }
        tell();
      }
    };
    const ends = await Promise.allSettled(Array.from({ length: Math.min(AT_ONCE, pictured.length) }, work));
    signal.throwIfAborted();
    for (const end of ends) if (end.status === "rejected") throw end.reason;
    // What the budget kept from being asked for at all.
    for (const p of pictured) if (!written.has(p.page) && !lost.includes(p.page)) lost.push(p.page);

    const read = pages.map((p) => ({ page: p.page, text: written.get(p.page) ?? p.text, fromPicture: written.has(p.page) }));
    if (![...have, ...read].some((p) => p.text.trim()))
      throw new PdfError(stop ? (stop as Error).message : lost.length ? "Its pages are pictures, and they couldn’t be read. Try again in a moment." : "There’s nothing to read in this PDF.");
    const text = joinPages([...have, ...read]);
    if (new Blob([text]).size > importLimit) throw new PdfError("That’s more than 2 MB of text. Import it again and choose fewer pages.");
    const count = lost.length === 1 ? `Page ${lost[0]} has` : `${lost.length} pages have`;
    return {
      path,
      text,
      pdf: { hash, pages: plan.pages, ...(missing().length ? { lost: missing() } : {}) },
      ...(lost.length ? { note: `${count} formulas or pictures that couldn’t be written down${stop ? ", because this month’s budget is used up" : ""}. Import the file again to try once more.` } : {}),
    };
  } finally {
    pdf.close();
  }
}
/** The text is stored: nothing has to be kept here any more. */
export const settled = (plan: Plan) => dropPages(plan.hash);
