// Only the standalone account server injects a verified account scope.
const identity =
  typeof document === "undefined"
    ? ""
    : document.querySelector<HTMLMetaElement>('meta[name="slate-account"]')
        ?.content || "";
export const accountId = /^[a-f0-9]{64}$/.test(identity) ? identity : "";
export const scoped = (name: string) =>
  accountId ? "slate-user-" + accountId + ":" + name : name;
export const preferences = {
  getItem: (key: string) => localStorage.getItem(scoped(key)),
  setItem: (key: string, value: string) =>
    localStorage.setItem(scoped(key), value),
  removeItem: (key: string) => localStorage.removeItem(scoped(key)),
};
export const cloudAccount = !!accountId && !!document.querySelector('meta[name="kettle-s3"]');
export async function deviceFolder(personal = false) {
  let root = await navigator.storage.getDirectory();
  if (accountId)
    root = await root.getDirectoryHandle("account-" + accountId, {
      create: true,
    });
  return root.getDirectoryHandle(personal ? "Account notes" : "My notes", { create: true });
}
export const accountFetch: typeof fetch = (url, init) => {
  const headers = new Headers(init?.headers);
  headers.set("X-Slate-Account", accountId);
  const bucket = document.querySelector<HTMLMetaElement>(
    'meta[name="kettle-s3"]',
  )?.content;
  if (
    bucket &&
    new URL(String(url), location.href).pathname.startsWith("/v1/vaults/")
  )
    return signedVault(bucket, String(url), headers, init);
  return fetch(url, { ...init, headers });
};

// Transfer ciphertext directly so the Lambda request size does not limit the vault.
async function signedVault(
  bucket: string,
  url: string,
  headers: Headers,
  init?: RequestInit,
) {
  const parsed = new URL(url, location.href);
  if (parsed.origin !== location.origin)
    throw Error("Unexpected sync endpoint");
  const id = parsed.pathname.split("/").pop();
  const write = init?.method === "PUT";
  const data = write ? JSON.parse(String(init?.body)) : null;
  const bytes = write ? new TextEncoder().encode(data.payload) : undefined;
  const checksum = bytes
    ? btoa(
        String.fromCharCode(
          ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
        ),
      )
    : undefined;
  headers.set("Content-Type", "application/json");
  const r = await fetch("/v1/vault", {
    method: "POST",
    headers,
    redirect: "error",
    signal: init?.signal,
    body: JSON.stringify({
      id,
      action: write ? "write" : "read",
      revision: data?.revision,
      size: bytes?.length,
      checksum,
    }),
  });
  const respond = (status: number, value = {}) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { "X-Slate-Sync": "1", "Content-Type": "application/json" },
    });
  if (r.headers.get("X-Slate-Sync") !== "1")
    throw Error("Invalid sync service");
  if (!r.ok) return respond(r.status);
  const grant = await r.json();
  if (new URL(grant.url).origin !== bucket)
    throw Error("Unexpected storage endpoint");
  const transfer = await fetch(grant.url, {
    method: write ? "PUT" : "GET",
    body: bytes,
    headers: grant.condition,
    signal: init?.signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!transfer.ok) return respond(transfer.status);
  if (write) return respond(r.status, { revision: grant.revision });
  if (Number(transfer.headers.get("content-length")) > 17 * 1024 * 1024)
    return respond(413);
  return respond(200, {
    revision: grant.revision,
    payload: await transfer.text(),
  });
}
