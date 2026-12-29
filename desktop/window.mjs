// What the window may do, as plain functions that the tests can call.

/** The header that shows the server that a request is from the window (proxy.ts). */
export const HEADER = "x-learnbetter-window";
/** How the live version ends when another checkout's has its data (live.mjs). */
export const TAKEN = 3;

/** Whether a request gets the secret: it goes to the app's own server and comes
    from the app's page itself or its workers, not from a page inside it. */
export function trusted({ url, frame }, origin) {
  if (!URL.canParse(url) || new URL(url).origin !== origin) return false;
  return !frame || frame.parent === null;
}
/** What becomes of an address that a page wants to open: it stays inside, goes to the browser, or nowhere. */
export function leadsTo(url, origin) {
  if (!URL.canParse(url)) return "nowhere";
  const { protocol, origin: at, username } = new URL(url);
  if (at === origin) return "inside";
  return (protocol === "https:" || protocol === "http:" || protocol === "mailto:") && !username ? "browser" : "nowhere";
}
/** The origin of a server on this computer, or nothing for any other address. */
export function nearby(url) {
  if (!url || !URL.canParse(url)) return;
  const { protocol, hostname, origin } = new URL(url);
  return protocol === "http:" && (hostname === "127.0.0.1" || hostname === "localhost") ? origin : undefined;
}
/** The microphone and copying, for the app's own page. Nothing else, and nobody else. */
export function permitted(permission, asking, origin, media = []) {
  if (!URL.canParse(asking) || new URL(asking).origin !== origin) return false;
  if (permission === "media") return media.every((kind) => kind === "audio");
  return permission === "clipboard-sanitized-write" || permission === "fullscreen";
}
