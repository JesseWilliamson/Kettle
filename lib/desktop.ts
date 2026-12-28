// The app on one's own computer, as the page knows it: what is connected there
// (Settings, Models), the account it may be signed in to (Settings, Account), and
// everything as one file. Only that app loads this.
import { create } from "zustand";
import { accountFetch, onComputer, preferences, scopeOf } from "./account";
import { ApiError, call, failure } from "./api";
import { allSent, useDatabases } from "./databases";
import { offer } from "./mind";
import { loadNotes, saveNow, useNotes } from "./notes";
import { getRoute } from "./route";
import { NO_KEYCHAIN, type Connection, type Desktop, type Linked, type SigningIn } from "./schema/desktop";
import type { OwnModel } from "./schema/models";
import { sessionFor } from "./sessions";
import { loadChats, loadGraph, loadUsage, setApp } from "./store";

export const useDesktop = create<{
  desktop?: Desktop;
  /** The account that the page shows. */
  link?: Linked;
  /** How far signing in is. "asks": the computer has no keychain, so the person says how the sign-in may be stored. */
  signing: SigningIn | { state: "asks" };
  /** Signing in, or out, is being carried out. */
  busy?: boolean;
}>(() => ({ link: onComputer?.link, signing: { state: "none" } }));
const { setState: set, getState: get } = useDesktop;

type Ask = {
  state: object;
  connect: Record<string, unknown>;
  remove: { id: string };
  adapter: { agent: string };
  set: { background?: string; budgetUsd?: number };
};
/** Asks for a change, and takes over how things are after it. */
export async function change<K extends keyof Ask>(what: K, input: Ask[K]): Promise<Desktop> {
  // An agent has to start first, and an adapter comes from the internet.
  const desktop = await call<Desktop>("/v2/desktop/" + what, input, what === "adapter" ? 180_000 : 90_000);
  offer(desktop.offered, desktop.own);
  set({ desktop });
  return desktop;
}
export const loadDesktop = () => change("state", {});
/** Looks whether a connection works, at no cost. */
export const tryConnection = (input: Record<string, unknown>) => call<{ note?: string; found?: string[] }>("/v2/desktop/test", input, 90_000);

// The account ------------------------------------------------------------------

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What was written gets to where it belongs before the app is about something
    else. What doesn't in a few seconds stays in this window, for when it is back. */
const settled = () =>
  Promise.race([
    Promise.allSettled([...Object.keys(useNotes.getState().docs).map((id) => saveNow(id)), ...Object.keys(useDatabases.getState().held).map((id) => allSent(id))]),
    wait(5000),
  ]);
const UNSENT = "learnbetter:unsent";
/** The page belongs to one account, so another one gets another page. Words that
    were written for a chat and not sent, or not taken, go along. */
function reopen() {
  const { draft, messages } = sessionFor().view;
  const words = draft.trim() ? draft : messages.at(-1)?.state === "error" ? messages.at(-2)?.text : "";
  if (words) sessionStorage.setItem(UNSENT, words);
  if (getRoute().view === "settings") location.reload();
  else location.assign("/");
}
const unsent = sessionStorage.getItem(UNSENT);
sessionStorage.removeItem(UNSENT);
if (unsent) sessionFor().setDraft(unsent);

/** Opens the browser to sign in there, and goes on when it is done. */
export async function signIn(store?: "weak" | "session") {
  set({ signing: { state: "waiting" } });
  try {
    await call("/v2/desktop/sign-in", store ? { store } : {});
  } catch (e) {
    return set({ signing: e instanceof ApiError && e.message === NO_KEYCHAIN ? { state: "asks" } : { state: "failed", error: failure(e) } });
  }
  while (get().signing.state === "waiting") {
    await wait(700);
    // An answer that doesn't come is asked for again.
    const signing = await call<SigningIn>("/v2/desktop/signing-in").catch(() => undefined);
    if (get().signing.state !== "waiting" || !signing) continue;
    if (signing.state === "connected") return enter();
    if (signing.state !== "waiting") set({ signing });
  }
}
async function enter() {
  set({ busy: true });
  // In an account that ended nothing would arrive.
  if (!get().link) await settled();
  try {
    const { same, account } = await call<{ same: boolean; account: string }>("/v2/desktop/enter", {}, 60_000);
    if (same) {
      set({ signing: { state: "none" }, busy: false });
      return resume();
    }
    // It looks as it did, unless this account was here before.
    for (const key of ["learnbetter:appearance", "learnbetter:sidebar", "learnbetter:mind"]) {
      const now = preferences.getItem(key);
      if (now !== null && localStorage.getItem(scopeOf(account) + key) === null) localStorage.setItem(scopeOf(account) + key, now);
    }
    reopen();
  } catch (e) {
    set({ signing: { state: "failed", error: failure(e) }, busy: false });
  }
}
/** Opens the browser once more, where it was closed. */
export const openAgain = () => void call("/v2/desktop/again").catch(() => {});
export function giveUp() {
  const { state } = get().signing;
  set({ signing: { state: "none" } });
  if (state === "waiting") void call("/v2/desktop/cancel").catch(() => {});
}
/** The site's own page about the account, in the browser. */
export const manage = () => call("/v2/desktop/manage");

const LEFT = "learnbetter:left-unsaid";
/** From the account back to what is on this computer. */
export async function leave() {
  set({ busy: true });
  try {
    if (get().link?.state === "in") await settled();
    const { told } = await call<{ told: boolean }>("/v2/desktop/sign-out", {}, 30_000);
    if (!told) sessionStorage.setItem(LEFT, get().link?.site ?? "");
    reopen();
  } catch (e) {
    set({ busy: false });
    throw e;
  }
}
/** The site that wasn't told of it, once after leaving. */
export function leftUnsaid() {
  const site = sessionStorage.getItem(LEFT);
  sessionStorage.removeItem(LEFT);
  return site ?? undefined;
}

/** The account answers again: what waited is sent, and what is missing loaded. */
function resume() {
  set(({ link }) => ({ link: link && { ...link, state: "in" } }));
  setApp({ signedOut: false });
  window.dispatchEvent(new Event("online"));
  void loadChats();
  void loadGraph();
  void loadNotes();
  void loadUsage();
}
/** Looks how it is with the account. */
export async function look() {
  const { link } = get();
  if (!link) return;
  const status = await accountFetch("/v1/session", { cache: "no-store", redirect: "error" }).then((r) => r.status, () => 0);
  // The app itself didn't answer.
  if (!status) return;
  if (status < 300 && get().link?.state !== "in") return resume();
  const state = status === 401 ? "ended" : status === 503 ? "unreachable" : undefined;
  if (state && get().link?.state !== state) set({ link: { ...link, state } });
}

export async function exportAll(): Promise<{ file: Blob; name: string }> {
  const r = await accountFetch("/v2/desktop/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) throw new ApiError("Couldn’t put the file together. Try again.", r.status);
  return { file: await r.blob(), name: `Learnbetter ${new Date().toLocaleDateString("en-CA")}.zip` };
}
export async function importAll(file: File) {
  const r = await accountFetch("/v2/desktop/import", { method: "PUT", body: file });
  if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error || "The file couldn’t be imported.", r.status);
}

/** What a connection offers, in a few words. */
export function about(c: Connection): string {
  if (c.kind === "anthropic") return "Claude models";
  if (c.kind === "openrouter") return "GPT and Kimi models";
  const names = (c as Extract<Connection, { models: unknown }>).models.map((m) => m.name);
  return names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
}
/** What it costs. Never a figure nobody knows. */
export function costs(c: Connection, own: OwnModel[]): string {
  if (c.kind === "agent") return "Counts towards the plan or key you use in " + c.name;
  const price = c.kind === "openai" ? own.find((m) => m.id.startsWith(`own:${c.id}/`))?.price : "known";
  return price === "free" ? "Runs on your own computer, free" : price === "known" ? "Billed to your key; the cost is shown under each reply" : "What it costs isn’t known here";
}
