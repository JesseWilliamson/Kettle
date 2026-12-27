// ElevenLabs, which turns speech into text and reads aloud. The key stays here:
// the page never gets it, only a list of voices and passes. A pass opens one
// connection, for one of the two, and says nothing about who asked. It is void
// after its use or 15 minutes.
// https://elevenlabs.io/docs/api-reference/single-use/create
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { LibraryVoice, VoiceChoice } from "@/lib/schema/voice";
import type { Accent } from "@/lib/speech/languages";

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

let secret: Promise<string> | undefined;
function key() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  secret ??= new SecretsManagerClient({})
    .send(new GetSecretValueCommand({ SecretId: process.env.ELEVENLABS_SECRET_ARN }))
    .then((r) => r.SecretString!.trim());
  secret.catch(() => (secret = undefined));
  return secret;
}

export class Refused extends Error {
  status: number;
  // Only the number: what they answer could repeat the request.
  constructor(what: string, status: number) {
    super("ElevenLabs refused " + what + ": " + status);
    this.status = status;
  }
}
async function send(path: string, method: "GET" | "POST", body?: object, wait = 10_000) {
  const r = await fetch("https://api.elevenlabs.io/v1/" + path, {
    method,
    headers: { "xi-api-key": await key(), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(wait),
  });
  if (!r.ok) throw new Refused(path.split(/[/?]/)[0], r.status);
  return r;
}
const ask = async (path: string, method: "GET" | "POST", body?: object) => (await send(path, method, body)).json();

/** `lang` and `accent`: as its owner labels it, such as "vi" and "northern".
    `who`: "Female, young". */
export type Voice = VoiceChoice & { url?: string; lang?: string; accent?: string; who?: string };
let voices: { list: Promise<Voice[]>; at: number } | undefined;
const capital = (s: string) => s.replace(/^\p{L}/u, (c) => c.toUpperCase());
const isVoiceId = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{10,40}$/.test(id);
const isOwner = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9]{10,80}$/.test(id);
const link = (url: unknown) => (typeof url === "string" && url.startsWith("https://") ? url : undefined);
/** "us midwest" as "US Midwest accent". */
const accentOf = (label: unknown, city?: string) =>
  label ? String(label).split(" ").map(capital).join(" ").replace(/^U[sk]\b/, (c) => c.toUpperCase()).slice(0, 40) + " accent" + (city ? ` (${city})` : "") : "";
/** "Adam Tyler - Friendly Explainer" is a name and how it sounds. */
function named(full: string) {
  const [name, ...title] = full.trim().split(/\s+[-–—]\s+/);
  return { name: name.slice(0, 60), title: capital(title.join(", ").toLowerCase()) };
}
const whoOf = ({ gender, age }: { gender?: unknown; age?: unknown }) => capital([gender, age].filter(Boolean).map((word) => String(word).replace(/_/g, "-")).join(", ")).slice(0, 40);
export const about = (...parts: string[]) => parts.filter(Boolean).join(" · ").slice(0, 120);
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
          const { name, title } = named(v.name);
          const url = link(v.preview_url);
          const { language, accent } = v.labels ?? {};
          const who = whoOf(v.labels ?? {});
          return { id: v.voice_id, name, about: about(title, accentOf(accent)), sample: !!url, url, ...(language && { lang: codeHere(language) }), ...(accent && { accent: String(accent) }), ...(who && { who }) };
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
  libraries.clear();
}

/** The sample ElevenLabs has of a voice: it costs nothing. The page can't give an
    address, only one of the voices. */
export async function voiceSample(voice?: Pick<Voice, "url">): Promise<ArrayBuffer | null> {
  const url = voice?.url;
  if (!url) return null;
  const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok || Number(r.headers.get("content-length") ?? 0) > MOST_SAMPLE) return null;
  const sound = await r.arrayBuffer();
  return sound.byteLength > MOST_SAMPLE ? null : sound;
}
const MOST_SAMPLE = 3_000_000;

export async function voicePass(use: VoiceUse): Promise<{ token: string }> {
  const { token } = await ask("single-use-token/" + kinds[use], "POST");
  if (typeof token !== "string" || !token) throw Error("ElevenLabs gave no pass");
  return { token };
}

// Native voices -------------------------------------------------------------------

/** Codes ElevenLabs writes in its own way. */
const THEIRS: Record<string, string> = { nb: "no" };
const codeThere = (lang: string) => THEIRS[lang] ?? lang;
const codeHere = (code: unknown) => Object.keys(THEIRS).find((lang) => THEIRS[lang] === code) ?? String(code);

/** Enough to find one by ear. The rest is in the library itself. */
const MOST_SHARED = 30;
/** `full`: its whole name there, "Trung Caha - Clear, Firm and Informative". */
export type SharedVoice = Omit<LibraryVoice, "added"> & { full: string; url?: string };
type Library = { voices: SharedVoice[]; more: boolean };
const libraries = new Map<string, { list: Promise<Library>; at: number }>();
/** Voices that others share in ElevenLabs' library, of people who speak the
    language natively, the most used first. */
export function sharedVoices(lang: string, accent?: Accent): Promise<Library> {
  const key = lang + "|" + (accent?.name ?? "");
  const known = libraries.get(key);
  if (known && Date.now() - known.at < VOICES_MS) return known.list;
  const list = search(lang, accent);
  const mine = { list, at: Date.now() };
  libraries.set(key, mine);
  list.catch(() => libraries.get(key) === mine && libraries.delete(key));
  return list;
}
const bare = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "");
/** Whether a voice's own words name a city: "Hanoi", "Ha Noi" or "Hà Nội". */
const names = (v: any, city: string) => new RegExp("(?<!\\p{L})" + [...bare(city)].join("\\s?") + "(?!\\p{L})", "iu").test(bare([v.name, v.descriptive, v.description].join(" · ")));
// https://elevenlabs.io/docs/api-reference/voices/voice-library/get-shared
async function search(lang: string, accent?: Accent): Promise<Library> {
  const every = {
    language: codeThere(lang),
    sort: "usage_character_count_1y",
    page_size: "100",
    // Some cost several times as much, and some refuse texts on their own terms.
    include_custom_rates: "false",
    include_live_moderated: "false",
  };
  const queries: Record<string, string>[] = accent ? [...accent.find.map((label) => ({ accent: label })), ...(accent.said ? [{ search: accent.said }] : [])] : [{}];
  const pages: { voices: any[]; has_more: boolean }[] = await Promise.all(queries.map((query) => ask("shared-voices?" + new URLSearchParams({ ...every, ...query }), "GET")));
  const found = new Map<string, any>();
  for (const v of pages.flatMap((page) => page.voices ?? [])) {
    if (!isVoiceId(v?.voice_id) || !isOwner(v.public_owner_id) || typeof v.name !== "string" || !link(v.preview_url)) continue;
    // It lists voices of other languages that speak this one too.
    if (v.language !== every.language || /cantonese/i.test(v.accent ?? "")) continue;
    if ((v.rate ?? 1) > 1 || v.fiat_rate || v.live_moderation_enabled || v.add_blocked_reason) continue;
    // Many call theirs only "standard" and name the city in the description.
    if (accent && ![...accent.find, "standard"].includes(v.accent)) continue;
    found.set(v.voice_id, v);
  }
  // "Northern" is wider than Hanoi, so those that name it come first.
  const city = (v: any) => (accent?.said && names(v, accent.said) ? accent.name : undefined);
  const voices = [...found.values()].sort((a, b) => Number(!!city(b)) - Number(!!city(a)) || (b.usage_character_count_1y ?? 0) - (a.usage_character_count_1y ?? 0));
  return {
    voices: voices.slice(0, MOST_SHARED).map((v) => {
      const { name, title } = named(v.name);
      return { id: v.voice_id, owner: v.public_owner_id, full: v.name.slice(0, 100), name, accent: String(v.accent ?? "").slice(0, 40), about: about(title, accentOf(v.accent, city(v)), whoOf(v)), sample: true, url: v.preview_url };
    }),
    more: voices.length > MOST_SHARED || pages.some((page) => page.has_more),
  };
}
/** Adds a voice of the library to the account at ElevenLabs, where it has to be
    before it can speak. Only when the person chose it. The key needs "Voices: write".
    https://elevenlabs.io/docs/api-reference/voices/voice-library/add-sharing-voice */
export async function addVoice({ id, owner, full }: Pick<SharedVoice, "id" | "owner" | "full">): Promise<string> {
  const { voice_id } = await ask(`voices/add/${owner}/${id}`, "POST", { new_name: full });
  forgetVoices();
  return isVoiceId(voice_id) ? voice_id : id;
}

/** The model that says a language best: a phrase to learn from is worth a second's
    wait, and is made once. The one that reads replies is the quicker v4 Turbo. */
export const PHRASE_MODEL = "eleven_v4";
/** Even, as somebody who says it for others to repeat. */
const PHRASE_SETTINGS = { stability: 0.6, similarity_boost: 0.75 };
/** A phrase as MP3. `lang` is given, as one or two words could be of several. */
export async function speech(voice: string, lang: string, text: string): Promise<Buffer> {
  const r = await send(`text-to-speech/${voice}?output_format=mp3_44100_128`, "POST", { text, model_id: PHRASE_MODEL, language_code: codeThere(lang), voice_settings: PHRASE_SETTINGS }, 25_000);
  return Buffer.from(await r.arrayBuffer());
}
