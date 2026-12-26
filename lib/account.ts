// The account this page was opened for. The server puts it in the page
// (app/(app)/[[...view]]/page.tsx) after checking the sign-in.
const meta = (name: string) =>
  typeof document === "undefined"
    ? ""
    : document.querySelector<HTMLMetaElement>(`meta[name="fillament-${name}"]`)?.content || "";

export const accountId = meta("account");
/** What to call the person. */
export const accountName = meta("name");
/** Whether this deployment can chat. */
export const chatAvailable = meta("chat") === "1";
/** Where sound goes to become text, or "" where the browser does that itself. */
export const voiceHost = meta("voice");
/** Whether other models than Claude are connected. */
export const otherModels = meta("models") === "1";
/** Where interactive pages open, or "" where there are none. */
export const interactiveUrl = meta("interactive");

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
