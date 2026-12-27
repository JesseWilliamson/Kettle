// The other static page on the sandbox's domain: it shows a page or a picture of
// another site that somebody put in a note. The app's own policy so stays closed
// to other sites, and what is shown can reach neither the app nor its storage.
// The address comes after the #, which no server sees.
import { createHash } from "node:crypto";

export const EMBED_PATH = "/embed.html";
const script = `(function () {
  if (parent === self) return;
  var to, picture;
  try {
    var asked = new URLSearchParams(location.hash.slice(1));
    to = new URL(asked.get("url"));
    picture = asked.get("as") === "picture";
  } catch (e) { return; }
  if (to.protocol !== "https:" || to.host === location.host || to.username || to.password) return;
  var shown = document.createElement(picture ? "img" : "iframe");
  var say = function (k) { parent.postMessage(JSON.stringify({ k: k, w: shown.naturalWidth || 0, h: shown.naturalHeight || 0 }), "*"); };
  shown.onload = function () { say("shown"); };
  shown.onerror = function () { say("failed"); };
  if (picture) { shown.alt = ""; shown.referrerPolicy = "no-referrer"; }
  else {
    shown.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation");
    shown.allow = "fullscreen; picture-in-picture; encrypted-media";
    shown.title = asked.get("title") || to.host;
  }
  shown.src = to.href;
  document.body.append(shown);
})();`;
const style = `html,body{margin:0;height:100%;background:transparent;overflow:hidden}iframe,img{display:block;border:0;width:100%;height:100%}img{object-fit:contain}`;
export const EMBED_HTML = `<!doctype html><meta charset="utf-8"><title>From another site</title><style>${style}</style><body><script>${script}</script>`;

const hash = (text: string) => `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
export const embedPolicy = (appOrigin: string) =>
  ["default-src 'none'", "script-src " + hash(script), "style-src " + hash(style), "img-src https:", "frame-src https:", "base-uri 'none'", "form-action 'none'", `frame-ancestors ${appOrigin}`].join("; ");
export const embedHeaders = (appOrigin: string): Record<string, string> => ({
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": embedPolicy(appOrigin),
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), clipboard-read=(), clipboard-write=()",
  // Players want to know a site that shows them. This one says nothing of the app or the note.
  "referrer-policy": "strict-origin",
  "x-content-type-options": "nosniff",
});
/** Its address, beside that of interactive pages. */
export const embedUrl = (interactiveUrl: string) => (interactiveUrl ? new URL(EMBED_PATH, interactiveUrl).href : "");
