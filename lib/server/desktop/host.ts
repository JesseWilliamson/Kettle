// What the Electron program gives the server it starts (desktop/server.mjs): its
// folder, the keys it unlocked, and a way to have keys locked away again.
export type Host = {
  folder: string;
  version: string;
  keychain: { secure: boolean; name: string };
  /** The keys by connection. They are only ever in this process and, locked, in the keychain. */
  keys: Record<string, string>;
  /** Has exactly these stored. `weak`: also without a keychain, as the person agreed. */
  keep: (keys: Record<string, string>, weak: boolean) => Promise<void>;
  /** The one site whose accounts the app can sign in to: https://learnbetter.dev. */
  site: string;
  /** Only for tests: what stands in for AWS, on this computer. */
  storage?: string;
  /** Opens a page of the site in the system's browser. */
  open: (url: string) => void;
  /** Brings the window to the front, when the browser is done. */
  front: () => void;
};
const held = globalThis as { learnbetterHost?: Host };
export function host(): Host {
  if (!held.learnbetterHost) throw Error("The desktop app didn't say where its data is.");
  return held.learnbetterHost;
}
/** For tests, and used by desktop/server.mjs under the same name. */
export const setHost = (host: Host) => void (held.learnbetterHost = host);
