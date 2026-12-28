// Requests from the desktop app to Learnbetter's site. There is one such site,
// and the account's token goes nowhere else: not to another address in a
// request, nor to one that an answer points to.
import { DESKTOP_HEADER } from "@/lib/schema/desktop-link";
import { Unavailable } from "../errors";
import { host } from "./host";

export const OFFLINE = "Couldn’t reach Learnbetter. Check your connection.";
/** The site didn't answer, or nobody who could be the site did. */
export const offline = () => Object.assign(new Unavailable(OFFLINE), { offline: true });
export const isOffline = (e: unknown) => (e as { offline?: boolean } | null)?.offline === true;

type Asking = { token?: string; account?: string; headers?: HeadersInit; method?: string; body?: BodyInit | null; signal?: AbortSignal };

/** `path` begins with "/", and may have a query. */
export async function ask(path: string, { token, account, headers: more, method = "POST", body, signal }: Asking = {}): Promise<Response> {
  const { site } = host();
  const url = new URL(path, site);
  if (url.origin !== site) throw Error("This isn't an address of the site.");
  const headers = new Headers(more);
  headers.set("origin", site);
  if (token) headers.set(DESKTOP_HEADER, token);
  if (account) headers.set("x-slate-account", account);
  return reach(url, { method, headers, body, signal });
}
/** Says so when nobody answers, and never goes where an answer sends it. */
export async function reach(url: URL, init: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, redirect: "manual", cache: "no-store" }).catch((e) => {
    if (init.signal?.aborted) throw e;
    // Never the address or what was sent.
    console.error("site", e?.cause?.code ?? e?.name);
    throw offline();
  });
  // The site sends nobody on. Whoever does is somebody else, such as the sign-in page of a hotel's network.
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => {});
    throw offline();
  }
  return response;
}
/** What it says when it refuses. */
export const reason = async (response: Response): Promise<{ error?: string; update?: boolean }> => {
  const said = await response.json().catch(() => null);
  return said && typeof said === "object" ? { ...(typeof said.error === "string" && said.error ? { error: said.error } : {}), update: said.update === true } : {};
};
