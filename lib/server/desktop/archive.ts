// Everything in the app as one file, and back: a ZIP that other programs can
// open too. notes/ and chats/ are for reading, as Markdown. data/ is what the
// app stores, as it stores it, and is all that an import reads. Keys and
// connections aren't in it.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from "fflate";
import { sha256 } from "../auth";
import { everything } from "../dev";
import { Invalid } from "../errors";
import { services } from "../services";
import { host } from "./host";

type Stored = ReturnType<typeof everything>["bucket"]["objects"] extends Map<string, infer S> ? S : never;
type Listed = { key: string; file: string; etag: string; at?: string; metadata: Record<string, string> };
type Contents = { what: "learnbetter"; version: 1; made: string; objects: Listed[]; vectors: [string, { config: unknown; vectors: [string, unknown][] }][] };

const account = sha256("fillament-dev");
/** A title as the name of a file, which no two have. */
function naming() {
  const taken = new Set<string>();
  return (title: string) => {
    const plain = title.normalize("NFC").replace(/[\p{Cc}<>:"/\\|?*]+/gu, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80) || "Untitled";
    let name = plain;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${plain} ${n}`;
    taken.add(name.toLowerCase());
    return name + ".md";
  };
}

export async function exported(now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  const { bucket, vectors } = everything();
  const { notes, chats } = services();
  const files: Zippable = {};
  const noteFile = naming();
  for (const { id, name } of await notes.index(account)) {
    const note = await notes.get(account, id);
    if (note) files["notes/" + noteFile(note.title || name)] = strToU8(note.text);
  }
  const chatFile = naming();
  for (const { id } of await chats.list(account)) {
    const chat = await chats.get(account, id);
    if (!chat) continue;
    const said = chat.messages.map((m) => `## ${m.role === "user" ? "You" : "Learnbetter"}, ${m.at}\n\n${m.text}${m.question ? `\n\n> ${m.question.question.replace(/\n/g, "\n> ")}` : ""}`);
    files["chats/" + chatFile(chat.title)] = strToU8(`# ${chat.title}\n\n${said.join("\n\n")}\n`);
  }
  const objects = [...bucket.objects].map(([key, stored], i): Listed => {
    const file = `data/${i}`;
    // Already packed or not, storing is quick and safe.
    files[file] = new Uint8Array(stored.body);
    return { key, file, etag: stored.etag, ...(stored.at ? { at: stored.at.toISOString() } : {}), metadata: stored.metadata };
  });
  const contents: Contents = { what: "learnbetter", version: 1, made: now.toISOString(), objects, vectors: [...vectors.indexes].map(([name, { config, vectors }]) => [name, { config, vectors: [...vectors] }]) };
  files["data/contents.json"] = strToU8(JSON.stringify(contents));
  files["Read me.txt"] = strToU8("Everything from Learnbetter on your computer.\n\nnotes and chats hold what you wrote, to read or use anywhere.\ndata is what Learnbetter needs to import this file again: Settings, This computer, Import.\nYour keys and connected models aren't in here.\n");
  return zipSync(files, { level: 6 }) as Uint8Array<ArrayBuffer>;
}

/** Puts what is in a file in the place of everything here. What was here is kept beside it once. */
export function imported(file: Uint8Array): { objects: number; before?: string } {
  let files: Record<string, Uint8Array>;
  let contents: Contents;
  try {
    files = unzipSync(file, { filter: ({ name }) => name.startsWith("data/") });
    contents = JSON.parse(strFromU8(files["data/contents.json"]));
  } catch {
    throw new Invalid("This isn’t a file that Learnbetter exported, or it is damaged.");
  }
  if (contents.what !== "learnbetter" || !Array.isArray(contents.objects) || !Array.isArray(contents.vectors)) throw new Invalid("This isn’t a file that Learnbetter exported.");
  if (contents.version !== 1) throw new Invalid("This file is from a newer version of Learnbetter. Update the app first.");
  // All of it is read before anything is changed.
  const objects = contents.objects.map(({ key, file, etag, at, metadata }): [string, Stored] => {
    const bytes = files[file];
    if (typeof key !== "string" || !key || !bytes) throw new Invalid("Something is missing in this file, so nothing was changed.");
    const body = Buffer.from(bytes);
    return [key, { body, etag, checksum: createHash("sha256").update(body).digest("base64"), metadata: metadata ?? {}, ...(at ? { at: new Date(at) } : {}) }];
  });
  const { bucket, vectors, save } = everything();
  save();
  const [state, before] = ["state.bin", "state-before-import.bin"].map((name) => join(host().folder, name));
  if (existsSync(state)) copyFileSync(state, before);
  bucket.objects.clear();
  for (const [key, stored] of objects) bucket.objects.set(key, stored);
  vectors.indexes.clear();
  for (const [name, { config, vectors: list }] of contents.vectors) vectors.indexes.set(name, { config, vectors: new Map(list as [string, any][]) });
  save(true);
  return { objects: objects.length, ...(existsSync(before) ? { before } : {}) };
}
