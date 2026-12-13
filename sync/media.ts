import { getAttachment, type Vault } from "../vault";
import { validateAttachment, attachmentType } from "../attachment.mjs";
export async function collectMedia(paths: string[]) {
  const media: Vault = {};
  let total = 0;
  for (const path of paths) {
    const url = await getAttachment(path);
    if (!url) throw Error("Could not read attachment " + path);
    try {
      const blob = await (await fetch(url)).blob();
      total += blob.size;
      if (total > 9 * 1024 * 1024)
        throw Error("Attachments alone exceed the 12 MiB encoded sync limit.");
      media[path] = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onerror = () => reject(Error("Could not encode " + path));
        r.onload = () => resolve("base64:" + String(r.result).split(",")[1]);
        r.readAsDataURL(blob);
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return media;
}
export function unpack(files: Vault, media: Vault) {
  const notes: Vault = {},
    incoming = new Map<string, Blob>();
  for (const path in media)
    if (media[path] !== files[path])
      throw Error(
        "Attachment changed or removed on another device. Back up and reconcile " +
          path +
          " manually, then reload.",
      );
  for (const [path, body] of Object.entries(files)) {
    if (!attachmentType(path)) {
      notes[path] = body;
      continue;
    }
    if (Object.hasOwn(media, path)) continue;
    if (!body.startsWith("base64:")) throw Error("Invalid attachment " + path);
    const data = Uint8Array.from(atob(body.slice(7)), (c) => c.charCodeAt(0));
    incoming.set(
      path,
      new Blob([data], { type: validateAttachment(path, data) }),
    );
  }
  return { notes, incoming };
}
