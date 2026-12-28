// What judges a language in the browser: the speech model, one for all languages,
// and a small file for each. They come from Pronunciada's own page, from the
// version that belongs to ours, unless a file of one's own lies in the folder
// SPEECH_FILES names (cloud/SPEECH.md). Only local development has one.
import { createReadStream, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { PRONUNCIADA, type SpeechFiles } from "@/lib/speech/judged";

/** Files for 1.6.0. An address with "main" would change with their next version. */
const ORIGINAL = "https://huggingface.co/spaces/kimitonatsu/pronunciada/resolve/ad934921a1501018cf9e34406d37b2f6dbe58b2c/models/";
const MODEL = "model.onnx";

function own(name: string) {
  const folder = process.env.SPEECH_FILES;
  if (!folder || (name !== MODEL && !/^pronunciada-[a-z]{2,3}\.bin$/.test(name))) return;
  const path = join(/* turbopackIgnore: true */ folder, name);
  const found = statSync(path, { throwIfNoEntry: false });
  return found?.isFile() ? { path, size: found.size, at: found.mtime } : undefined;
}
const when = (at: Date) => at.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function speechFiles(lang: string): SpeechFiles {
  const names = [MODEL, `pronunciada-${lang}.bin`];
  const mine = names.map(own);
  // A changed file has another address, so a browser fetches it again.
  const [model, language] = names.map((name, i) => (mine[i] ? `/v2/speech/files?name=${name}&v=${mine[i].at.getTime()}-${mine[i].size}` : ORIGINAL + name));
  const notes = [mine[1] && "own file of " + when(mine[1].at), mine[0] && "own model of " + when(mine[0].at)].filter(Boolean);
  return { model, language, judge: [`pronunciada ${PRONUNCIADA}`, lang, ...notes].join(" · ") };
}

/** A file of one's own. */
export function speechFile(name: string): Response | undefined {
  const file = own(name);
  if (!file) return;
  return new Response(Readable.toWeb(createReadStream(file.path)) as ReadableStream, { headers: { "content-type": "application/octet-stream", "content-length": String(file.size) } });
}
