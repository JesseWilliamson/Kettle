// Shared by the browser renderer and Electron's privileged file boundary.
// Supported containers are verified against their header before writing or displaying.
const types = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
  webm: "video/webm",
  mp4: "video/mp4",
  mov: "video/quicktime",
  ogv: "video/ogg",
  pdf: "application/pdf",
};
export const attachmentLimit = 50_000_000;
export function attachmentType(key) {
  if (typeof key !== "string" || !key.includes(".")) return;
  const ext = key.split(".").pop().toLowerCase();
  return Object.hasOwn(types, ext) ? types[ext] : undefined;
}
export function validateAttachment(key, data) {
  const type = attachmentType(key);
  if (!type) throw Error("Unsupported attachment type");
  if (
    !(data instanceof Uint8Array) ||
    !data.length ||
    data.byteLength > attachmentLimit
  )
    throw Error("Attachments must contain data and be at most 50 MB");
  const at = (offset, signature) => {
    for (let i = 0; i < signature.length; i++)
      if (data[offset + i] !== signature.charCodeAt(i)) return false;
    return true;
  };
  let match = false;
  switch (type) {
    case "image/jpeg":
      match = at(0, "\xff\xd8\xff");
      break;
    case "image/png":
      match = at(0, "\x89PNG\r\n\x1a\n") && at(12, "IHDR");
      break;
    case "image/gif":
      match = at(0, "GIF87a") || at(0, "GIF89a");
      break;
    case "image/webp":
      match = at(0, "RIFF") && at(8, "WEBP");
      break;
    case "image/avif":
      match =
        at(4, "ftyp") && (at(8, "avif") || at(8, "avis") || at(8, "mif1"));
      break;
    case "audio/wav":
      match = at(0, "RIFF") && at(8, "WAVE");
      break;
    case "audio/mpeg":
      match = at(0, "ID3") || (data[0] === 255 && (data[1] & 0xe0) === 0xe0);
      break;
    case "audio/flac":
      match = at(0, "fLaC");
      break;
    case "audio/ogg":
    case "video/ogg":
      match = at(0, "OggS");
      break;
    case "audio/mp4":
    case "video/mp4":
    case "video/quicktime":
      match = at(4, "ftyp") || at(4, "moov") || at(4, "mdat");
      break;
    case "video/webm":
      match = at(0, "\x1a\x45\xdf\xa3");
      break;
    case "application/pdf":
      match = at(0, "%PDF-");
      break;
  }
  if (!match) throw Error("Attachment content does not match its extension");
  return type;
}
