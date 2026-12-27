// Says a phrase with ElevenLabs, where ELEVENLABS_API_KEY and the voice for its
// language (ELEVENLABS_VOICE_VI, or ELEVENLABS_VOICE for all) are set. Each
// phrase is made once and kept in .data, as it is paid by the letter.
import { createHash } from "node:crypto";
import { Phrase } from "../speech/schema";
import { Invalid, Unavailable } from "./errors";
import { files, type Files } from "./files";

const MODEL = "eleven_v4";
/** Codes that ElevenLabs writes in its own way. */
const THEIRS: Record<string, string> = { nb: "no" };
const voiceFor = (lang: string) => process.env["ELEVENLABS_VOICE_" + lang.toUpperCase()] || process.env.ELEVENLABS_VOICE || "";
export const hasVoice = (lang: string) => !!process.env.ELEVENLABS_API_KEY && /^[A-Za-z0-9]{10,40}$/.test(voiceFor(lang));
/** ElevenLabs reads brackets as directions, slashes as phonetic spelling and tags as pauses. */
export const sayable = (text: string) => text.toWellFormed().normalize("NFC").replace(/[[\]{}<>/\\|*_`#]+/g, " ").replace(/\s+/g, " ").trim();

const making = new Map<string, Promise<Buffer>>();
async function make(name: string, voice: string, lang: string, text: string, kept: Files) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json" },
    body: JSON.stringify({ text, model_id: MODEL, language_code: THEIRS[lang] ?? lang, voice_settings: { stability: 0.6, similarity_boost: 0.75 } }),
    signal: AbortSignal.timeout(25_000),
  }).catch(() => undefined);
  if (!r?.ok) {
    console.error("voice", r?.status ?? "unreachable");
    throw new Unavailable("The voice couldn’t be reached. Try again in a moment.");
  }
  const sound = Buffer.from(await r.arrayBuffer());
  await kept.write(name, sound);
  return sound;
}
export async function spoken(input: unknown, kept: Files = files): Promise<Buffer> {
  const phrase = Phrase.pick({ lang: true, text: true }).safeParse(input).data;
  const text = sayable(phrase?.text ?? "");
  if (!phrase || !/[\p{L}\p{N}]/u.test(text)) throw new Invalid("This can’t be read aloud.");
  if (!hasVoice(phrase.lang)) throw new Unavailable("No voice is set up for this language.");
  const voice = voiceFor(phrase.lang);
  const name = "voice/" + createHash("sha256").update(JSON.stringify([MODEL, voice, phrase.lang, text])).digest("hex") + ".mp3";
  const before = await kept.read(name);
  if (before) return before;
  if (!making.has(name)) making.set(name, make(name, voice, phrase.lang, text, kept).finally(() => making.delete(name)));
  return making.get(name)!;
}
