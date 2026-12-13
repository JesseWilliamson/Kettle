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
export async function deviceFolder() {
  let root = await navigator.storage.getDirectory();
  if (accountId)
    root = await root.getDirectoryHandle("account-" + accountId, {
      create: true,
    });
  return root.getDirectoryHandle("My notes", { create: true });
}
export const accountFetch: typeof fetch = (url, init) => {
  const headers = new Headers(init?.headers);
  headers.set("X-Slate-Account", accountId);
  return fetch(url, { ...init, headers });
};
