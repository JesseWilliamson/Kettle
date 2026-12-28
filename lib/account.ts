// The account this page was opened for. The server puts it in the page
// (app/(app)/[[...view]]/page.tsx) after checking the sign-in.
import type { OnComputer } from "./schema/desktop";

const meta = (name: string) =>
  typeof document === "undefined"
    ? ""
    : document.querySelector<HTMLMetaElement>(`meta[name="learnbetter-${name}"]`)?.content || "";

export const accountId = meta("account");
/** What to call the person. */
export const accountName = meta("name");
/** Whether this deployment can chat. */
export const chatAvailable = meta("chat") === "1";
/** Where sound goes to become text, or "" where the browser does that itself. */
export const voiceHost = meta("voice");
/** Whether other models than Claude are connected. */
export const otherModels = meta("models") === "1";
/** In the app on one's own computer: the models connected there, and the account it is signed in to. */
export const onComputer: OnComputer | undefined = process.env.DESKTOP_SITE === "1" && meta("desktop") ? JSON.parse(meta("desktop")) : undefined;
/** What the page shows is on this computer alone, and in no account. */
export const isLocal = !!onComputer && !onComputer.link;
/** What the page is on, in words for the person: "This browser has no voice for French." */
export const device = process.env.DESKTOP_SITE === "1" ? "computer" : "browser";
/** Where interactive pages open, or "" where there are none. */
export const interactiveUrl = meta("interactive");

// Until 28 December 2026 the app was called Fillament, and so were the keys of what
// it keeps in the browser: settings, and words that weren't saved yet.
if (typeof document !== "undefined")
  try {
    for (const key of Object.keys(localStorage).filter((k) => /(^|:)fillament:/.test(k))) {
      const now = key.replace("fillament:", "learnbetter:");
      if (localStorage.getItem(now) === null) localStorage.setItem(now, localStorage.getItem(key)!);
      localStorage.removeItem(key);
    }
  } catch {} // no storage, or none left

/** Where this account's settings are kept in the browser. */
export const scopeOf = (account: string) => "slate-user-" + account + ":";
const scoped = (key: string) => scopeOf(accountId) + key;
export const preferences = {
  getItem: (key: string) => localStorage.getItem(scoped(key)),
  setItem: (key: string, value: string) => localStorage.setItem(scoped(key), value),
  removeItem: (key: string) => localStorage.removeItem(scoped(key)),
};

/** fetch() that tells the server which account the page belongs to. */
export const accountFetch: typeof fetch = (url, init) => {
  const headers = new Headers(init?.headers);
  headers.set("X-Slate-Account", accountId);
  return fetch(url, { ...init, headers });
};
