// The one static page on the sandbox's own domain. It waits for a sealed page
// from the app and becomes it. The brief's version stopped listening after the
// first message from anyone; this one ignores strangers and keeps waiting.
export const LOADER_PATH = "/interactive.html";
export const LOADER_HTML = `<!doctype html><meta charset="utf-8"><title>Interactive page</title><script>
addEventListener("message", function take(e) {
  if (e.source !== parent || !e.data || typeof e.data.html !== "string") return;
  removeEventListener("message", take);
  document.open();
  document.write(e.data.html);
  document.close();
});
parent.postMessage('{"k":"waiting"}', "*");
</script>`;

/** The policy stays with the document after the page is written into it. */
export const loaderPolicy = (appOrigin: string) =>
  [
    "default-src 'none'",
    // Each page's own policy narrows this to the scripts we rewrote.
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data:",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    // An origin of its own even when opened outside our frame.
    "sandbox allow-scripts",
    `frame-ancestors ${appOrigin}`,
  ].join("; ");
export const loaderHeaders = (appOrigin: string): Record<string, string> => ({
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": loaderPolicy(appOrigin),
  "origin-agent-cluster": "?1",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), clipboard-read=(), clipboard-write=()",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-dns-prefetch-control": "off",
});
