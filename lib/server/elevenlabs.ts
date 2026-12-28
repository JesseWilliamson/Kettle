// ElevenLabs, which turns speech into text and reads aloud. The key stays here:
// the page never gets it, only voices and passes. A pass opens one
// connection, for one of the two, and says nothing about who asked. It is void
// after its use or 15 minutes.
// https://elevenlabs.io/docs/api-reference/single-use/create
import { languageName, voiceLanguage, type Accent, type LibraryQuery, type VoiceChoice } from "@/lib/schema/voice";
import { keyOf } from "./secret";

/** What a pass is for, and the longest its connection may last (seconds). */
const kinds = {
  hear: "realtime_scribe?max_session_duration_seconds=600",
  // Not in their reference, which names tts_websocket; that one is refused.
  speak: "ttd_websocket",
};
/** "Adam Tyler, friendly explainer". Library voices can be withdrawn, so there
    is a second one, which ElevenLabs keeps for good: "Talia, warm soft guide".
    Its "default" voices, such as Alice, end on 31 December 2026. */
export const VOICE = "6EGP7RTBu9DVkJNS0xHj";
export const SPARE_VOICE = "OZ0L6eISlOejga3XjDFt";
const VOICES_MS = 10 * 60_000;

export type VoiceUse = keyof typeof kinds;
export const isVoiceUse = (use: unknown): use is VoiceUse => use === "hear" || use === "speak";

export class Refused extends Error {
  status: number;
  /** Their names for what is wrong, such as "missing_permissions". */
  codes: string;
  // No more than these: what they answer could repeat the request.
  constructor(what: string, status: number, codes = "") {
    super("ElevenLabs refused " + what + ": " + [status, codes].filter(Boolean).join(" "));
    this.status = status;
    this.codes = codes;
  }
}
/** https://elevenlabs.io/docs/eleven-api/resources/errors. `status` is the older of the two. */
async function codesOf(r: Response) {
  const { detail } = (await r.json().catch(() => undefined)) ?? {};
  return [detail?.code, detail?.status].filter((code) => typeof code === "string" && /^[a-z_]{1,60}$/.test(code)).join(" ");
}
type Method = "GET" | "POST" | "DELETE";
async function send(path: string, method: Method, body?: object, wait = 10_000) {
  const r = await fetch("https://api.elevenlabs.io/v1/" + path, {
    method,
    headers: { "xi-api-key": await keyOf("ELEVENLABS"), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(wait),
  });
  if (!r.ok) throw new Refused(path.split(/[/?]/)[0], r.status, await codesOf(r));
  return r;
}
const ask = async (path: string, method: Method, body?: object) => (await send(path, method, body)).json();

/** `copied`: it came from the library, so it can be added again after taking it out. */
export type Voice = VoiceChoice & { url?: string; copied?: boolean };
let voices: { list: Promise<Voice[]>; at: number } | undefined;
const capital = (s: string) => s.replace(/^\p{L}/u, (c) => c.toUpperCase());
export const isVoiceId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{10,40}$/.test(id);
const isOwner = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{10,80}$/.test(id);
/** An address of ElevenLabs' own: its servers, or its folder at Google. */
function link(address: unknown) {
  if (typeof address !== "string" || !URL.canParse(address)) return;
  const { protocol, hostname, port, pathname, href } = new URL(address);
  const theirs = /(^|\.)elevenlabs\.io$/.test(hostname) || (hostname === "storage.googleapis.com" && pathname.startsWith("/eleven-public-prod/"));
  return protocol === "https:" && !port && theirs ? href : undefined;
}
/** "us midwest" as "US Midwest accent". A voice of another language names that
    first: "Vietnamese, Northern accent". */
function accentOf({ accent, language }: { accent?: unknown; language?: unknown }) {
  const label = String(accent || "").replace(/^[a-z]{2,3}-/, "");
  const said = label && label !== "standard" ? label.split(" ").map(capital).join(" ").replace(/^U[sk]\b/, (c) => c.toUpperCase()).slice(0, 40) + " accent" : "";
  return [language && language !== "en" ? languageName(String(language)) : "", said].filter(Boolean).join(", ");
}
/** "Adam Tyler - Friendly Explainer" is a name and how it sounds. */
function named(full: string, sounds?: unknown) {
  const [name, ...title] = full.trim().split(/\s+[-–—]\s+/);
  return { name: name.slice(0, 60), title: capital((title.join(", ") || String(sounds || "")).toLowerCase()) };
}
const about = (...parts: string[]) => parts.filter(Boolean).join(" · ").slice(0, 120);
/** The voices that were added to the account at ElevenLabs, the default first, as
    they were at most `within` ago (ms). */
export function listVoices(within = VOICES_MS): Promise<Voice[]> {
  if (voices && Date.now() - voices.at < within) return voices.list;
  const before = voices?.list;
  const list = ask("voices", "GET").then(
    ({ voices }: { voices: any[] }) =>
      voices
        .filter((v) => isVoiceId(v?.voice_id) && typeof v.name === "string")
        // The premade ones end this year, and a withdrawn one has a date.
        .filter((v) => v.category !== "premade" && !((v.sharing?.disable_at_unix ?? Infinity) * 1000 < Date.now()))
        .sort((a, b) => Number(b.voice_id === VOICE) - Number(a.voice_id === VOICE))
        .map((v): Voice => {
          const { name, title } = named(v.name, v.labels?.descriptive);
          const url = link(v.preview_url);
          return { id: v.voice_id, name, about: about(title, accentOf(v.labels ?? {})), sample: !!url, url, copied: !v.is_owner && v.sharing?.status === "copied" };
        }),
  );
  const mine = (voices = { list, at: Date.now() });
  // An older list is better than none, and the next one asks again.
  mine.list = list.catch((e) => {
    if (voices === mine) voices = undefined;
    if (before) return before;
    throw e;
  });
  return mine.list;
}
export function forgetVoices() {
  voices = undefined;
  pages.clear();
  shared.clear();
  accents = undefined;
}
/** The list after a change of ours, which theirs may not show at once. */
async function changed(change: (list: Voice[]) => Voice[]) {
  const before = voices?.list;
  voices = undefined;
  const list = await listVoices().catch(() => before);
  if (list) voices = { list: Promise.resolve(change(list)), at: Date.now() };
}

// The library: voices that others share there ----------------------------------------
const PAGE = 40;
const MOST_PAGES = 200;
const MOST_SHARED = 5_000;
/** `full`: its whole name there, "Trung Caha - Clear, Firm and Informative". */
type SharedVoice = Voice & { url: string; owner: string; full: string };
export type LibraryResult = { voices: SharedVoice[]; total: number; more: boolean };
const pages = new Map<string, { page: Promise<LibraryResult>; at: number }>();
/** Those that were on a page, for their samples. */
const shared = new Map<string, SharedVoice>();
function keep<T>(map: Map<string, T>, key: string, value: T, most: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > most) map.delete(map.keys().next().value!);
}

/** What we offer of an answer of theirs. */
function offered(v: any): SharedVoice[] {
  const url = link(v?.preview_url);
  if (!url || !isVoiceId(v.voice_id) || !isOwner(v.public_owner_id) || typeof v.name !== "string") return [];
  // Some cost several times as much, and some refuse texts on terms of their own.
  if ((v.rate ?? 1) > 1 || v.fiat_rate || v.live_moderation_enabled || v.add_blocked_reason) return [];
  const { name, title } = named(v.name, v.descriptive);
  return [{ id: v.voice_id, owner: v.public_owner_id, full: v.name.slice(0, 100), name, about: about(title, accentOf(v)), sample: true, url }];
}
// https://elevenlabs.io/docs/api-reference/voices/voice-library/get-shared
async function search(query: Record<string, string>): Promise<LibraryResult> {
  const asked = Object.entries(query).filter(([, value]) => value);
  const found = await ask("shared-voices?" + new URLSearchParams([...asked, ["include_custom_rates", "false"], ["include_live_moderated", "false"]]), "GET");
  const voices: SharedVoice[] = (found.voices ?? []).flatMap(offered);
  for (const v of voices) keep(shared, v.id, v, MOST_SHARED);
  return { voices, total: Number(found.total_count) || 0, more: found.has_more === true };
}
/** One page of the library, as it was at most VOICES_MS ago. */
export function libraryPage({ search: words, language, accent, gender, age, use, sort, page: number }: LibraryQuery): Promise<LibraryResult> {
  const query = { search: words, language, accent, gender, age, use_cases: use, sort: sort === "newest" ? "created_date" : "usage_character_count_1y", page_size: String(PAGE), page: String(number) };
  const key = JSON.stringify(query);
  const known = pages.get(key);
  if (known && Date.now() - known.at < VOICES_MS) return known.page;
  const mine = { page: search(query), at: Date.now() };
  keep(pages, key, mine, MOST_PAGES);
  mine.page.catch(() => pages.get(key) === mine && pages.delete(key));
  return mine.page;
}
/** A voice of the library, if it is still offered. Their search also finds ids. */
export const sharedVoice = async (id: string, fresh = false): Promise<SharedVoice | undefined> =>
  (!fresh && shared.get(id)) || (await search({ search: id, page_size: "5" })).voices.find((v) => v.id === id);

const ACCENTS_MS = 24 * 60 * 60_000;
let accents: { all: Promise<(Accent & { language: string })[]>; at: number } | undefined;
/** The accents voices are labelled with, in a language.
    https://elevenlabs.io/docs/api-reference/voices/accents/get */
export async function accentsOf(language: string): Promise<Accent[]> {
  if (!accents || Date.now() - accents.at > ACCENTS_MS) {
    const mine = (accents = { all: ask("voices/accents", "GET").then((r) => r.accents), at: Date.now() });
    mine.all.catch(() => accents === mine && (accents = undefined));
  }
  return (await accents.all).filter((a) => a.language === language).map(({ accent, name }) => ({ accent, name }));
}

/** Adds a voice of the library to the account at ElevenLabs, where it has to be
    before it can speak. Only when the person chose it. The key needs "Voices: write".
    https://elevenlabs.io/docs/api-reference/voices/voice-library/add-sharing-voice */
export async function addVoice({ owner, full, ...voice }: SharedVoice): Promise<string> {
  const { voice_id } = await ask(`voices/add/${owner}/${voice.id}`, "POST", { new_name: full });
  const id = isVoiceId(voice_id) ? voice_id : voice.id;
  await changed((list) => (list.some((v) => v.id === id) ? list : [...list, { ...voice, id, copied: true }]));
  return id;
}
/** Takes one out of it. A voice somebody made there would be gone for good, so
    only one that is `copied`. https://elevenlabs.io/docs/api-reference/voices/delete */
export async function removeVoice(id: string) {
  await ask("voices/" + id, "DELETE");
  await changed((list) => list.filter((v) => v.id !== id));
}

const MOST_SAMPLE = 3_000_000;
/** The sample ElevenLabs has of a voice: it costs nothing. The page can't give an
    address, only a voice. */
export async function voiceSample(voice?: Pick<Voice, "url">): Promise<Uint8Array<ArrayBuffer> | null> {
  const url = voice?.url;
  if (!url) return null;
  // Without the key, and nowhere else than `link` allows.
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "error" });
  if (!r.ok || !r.body || Number(r.headers.get("content-length") ?? 0) > MOST_SAMPLE) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += part.byteLength) > MOST_SAMPLE) return null;
    parts.push(part);
  }
  return new Uint8Array(Buffer.concat(parts));
}

export async function voicePass(use: VoiceUse): Promise<{ token: string }> {
  const { token } = await ask("single-use-token/" + kinds[use], "POST");
  if (typeof token !== "string" || !token) throw Error("ElevenLabs gave no pass");
  return { token };
}

/** The model that says a language best: a phrase to learn from is worth a second's
    wait, and is made once. The one that reads replies is the quicker v4 Turbo. */
export const PHRASE_MODEL = "eleven_v4";
/** Even, as somebody who says it for others to repeat. */
const PHRASE_SETTINGS = { stability: 0.6, similarity_boost: 0.75 };
/** A phrase as MP3. `lang` is given, as one or two words could be of several. */
export async function speech(voice: string, lang: string, text: string): Promise<Buffer> {
  const r = await send(`text-to-speech/${voice}?output_format=mp3_44100_128`, "POST", { text, model_id: PHRASE_MODEL, language_code: voiceLanguage(lang), voice_settings: PHRASE_SETTINGS }, 25_000);
  return Buffer.from(await r.arrayBuffer());
}
