// Which addresses this deployment answers on, and the headers on everything.

export const securityHeaders = {
  "cache-control": "no-store, private",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
};

/** The origin a request came in on, or null for a host that isn't ours. The
    API Gateway address stays usable beside the site's own domain. */
export function originFor(host: string | null) {
  const { SITE_DOMAIN, APP_ORIGIN = "" } = process.env;
  if (SITE_DOMAIN && host === SITE_DOMAIN) return "https://" + SITE_DOMAIN;
  return host === null || host === new URL(APP_ORIGIN).host ? APP_ORIGIN : null;
}

/** The address people use the app on. */
export const siteOrigin = () => (process.env.SITE_DOMAIN ? "https://" + process.env.SITE_DOMAIN : process.env.APP_ORIGIN || "");

export const chatEnabled = () => !!process.env.CHAT_URL;
/** Where the page streams replies from: another origin, except in local dev. */
export const chatOrigin = () => (process.env.CHAT_URL ? new URL(process.env.CHAT_URL).origin : "");
/** The one page interactive pages open in, on a domain of its own
    (cloud/INTERACTIVE-PRODUCTION.md). Without it there are no such pages. */
export const interactiveUrl = () => (process.env.INTERACTIVE_URL ? new URL(process.env.INTERACTIVE_URL).href : "");
/** In the desktop app, signed in to an account: what its site has (desktop/link.ts). */
const linked = () => (process.env.DESKTOP_SITE === "1" ? (globalThis as { learnbetterLink?: { has?: { voice: boolean; models: boolean } } }).learnbetterLink?.has : undefined);
/** Whether there is a key for a service, here or in AWS (secret.ts reads it). */
const hasKey = (name: string) => !!(process.env[name + "_API_KEY"] || process.env[name + "_SECRET_ARN"]);
/** Where the page sends speech and gets it (elevenlabs.ts), or "" without a key. */
export const voiceHost = () => (hasKey("ELEVENLABS") || linked()?.voice ? "wss://api.elevenlabs.io" : "");
/** Where a browser gets what judges speech (speech-files.ts). Hugging Face sends
    it on to hosts of its own, such as us.aws.cdn.hf.co. */
export const speechHosts = "https://huggingface.co https://*.hf.co";
/** Whether chats can use models that aren't Claude (openrouter.ts). Not in trials
    on the person's Claude plan, which must never bill anything. */
export const otherModels = () => (hasKey("OPENROUTER") && process.env.LOCAL_CLAUDE !== "1") || !!linked()?.models;
