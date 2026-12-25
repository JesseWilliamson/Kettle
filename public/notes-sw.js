// Only a previously trusted browser can launch the editor offline.
// Auth requests, secrets and vault transfers never use this cache.
const cacheName = "kettle-shell-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    request.mode !== "navigate" ||
    request.method !== "GET" ||
    !["/", "/auth/login"].includes(url.pathname)
  )
    return;
  event.respondWith(navigate(request, url));
});
async function navigate(request, url) {
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    if (url.pathname !== "/" || url.search) throw error;
    const cached = await caches.match("/", { cacheName });
    if (!cached) throw error;
    return cached;
  }
  try {
    const cached = await caches.match("/", { cacheName });
    if (!cached) return response;
    const account = response.headers.get("x-kettle-account");
    if (!account || account !== cached.headers.get("x-kettle-account")) {
      await caches.delete(cacheName);
    } else if (response.ok) {
      const cache = await caches.open(cacheName);
      if (await cache.match("/")) await cache.put("/", response.clone());
    }
  } catch {
    /* The online response still works if browser storage is full. */
  }
  return response;
}
