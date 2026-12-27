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
/** Where the page sends speech and gets it (elevenlabs.ts), or "" without a key. */
export const voiceHost = () => (process.env.ELEVENLABS_API_KEY || process.env.ELEVENLABS_SECRET_ARN ? "wss://api.elevenlabs.io" : "");
/** Where a browser gets what judges speech (speech-files.ts). Hugging Face sends
    it on to hosts of its own, such as us.aws.cdn.hf.co. */
export const speechHosts = "https://huggingface.co https://*.hf.co";
/** Whether chats can use models that aren't Claude (openrouter.ts). Not in trials
    on the person's Claude plan, which must never bill anything. */
export const otherModels = () => !!process.env.OPENROUTER_API_KEY && process.env.LOCAL_CLAUDE !== "1";
