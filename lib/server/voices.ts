// Which voices read aloud: the one for replies, and one for each language that
// is being learnt, with its accent. Choices of the account, on all its devices.
import type { LibraryVoice, VoiceSettings } from "@/lib/schema/voice";
import { Learning } from "@/lib/schema/speech";
import { accentsOf, isLanguage, type Accent } from "@/lib/speech/languages";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import * as elevenlabs from "./elevenlabs";
import { about, Refused, SPARE_VOICE, VOICE, type Voice } from "./elevenlabs";
import { Invalid } from "./errors";
import { voiceHost } from "./site";

type VoiceDoc = { version: 1; voice?: string; learning?: Learning[] };
/** More would be a catalogue. */
const MOST_VOICES = 12;
const MOST_LANGUAGES = 10;
/** Somebody adds a voice at ElevenLabs and comes back here to choose it. */
const JUST_ADDED_MS = 15_000;
const GONE = "That voice isn’t available any more. Choose another.";

export function createVoices({ s3, bucket, service = elevenlabs }: { s3: Storage; bucket: string; service?: Pick<typeof elevenlabs, "listVoices" | "sharedVoices" | "addVoice" | "voiceSample"> }) {
  const document = createDocument<VoiceDoc>({ s3, bucket, path: "voice.json", shape: (doc) => ({ ...doc, version: 1 }) });
  const list = service.listVoices;
  /** The chosen one while it is there, else the default, else any. */
  const pick = (ids: string[], chosen?: string) => [chosen, VOICE].find((id) => id && ids.includes(id)) ?? ids[0] ?? VOICE;

  async function settings(account: string, next?: unknown): Promise<VoiceSettings> {
    if (!voiceHost()) return { voice: "", voices: [] };
    const [all, doc] = await Promise.all([list(), document.read(account)]);
    if (next !== undefined && !all.some((v) => v.id === next)) throw new Invalid(GONE);
    const { voice, learning = [] } = next === undefined ? doc : await document.update(account, (doc) => ({ ...doc, voice: next as string }));
    // Voices for phrases are chosen with their language. Replies are in English,
    // so somebody who learns that finds its voices here all the same.
    const forPhrases = (v: Voice) => v.id !== voice && v.lang !== "en" && learning.some((l) => l.voice === v.id || l.lang === v.lang);
    const voices = all.filter((v) => !forPhrases(v)).slice(0, MOST_VOICES);
    const chosen = all.find((v) => v.id === voice);
    if (chosen && !voices.includes(chosen)) voices.push(chosen);
    return { voice: pick(voices.map((v) => v.id), voice), voices: voices.map(({ id, name, about, sample }) => ({ id, name, about, sample })) };
  }
  /** For reading a reply. Never fails: the default may work without a list. */
  async function reading(account: string) {
    const [ids, chosen] = await Promise.all([
      list().then((voices) => voices.map((v) => v.id), () => undefined),
      document.read(account).then((doc) => doc.voice, () => undefined),
    ]);
    // Stored ones were checked against the list when they were chosen.
    const voice = ids ? pick(ids, chosen) : (chosen ?? VOICE);
    return { voice, spare: voice === SPARE_VOICE ? VOICE : SPARE_VOICE };
  }

  // Languages being learnt --------------------------------------------------------
  const learning = async (account: string): Promise<Learning[]> => (await document.read(account)).learning ?? [];
  const accentNamed = (lang: string, name: unknown): Accent | undefined => accentsOf(lang).find((a) => a.name === name) ?? accentsOf(lang)[0];
  function language(lang: unknown): string {
    if (!isLanguage(lang)) throw new Invalid("That language can’t be practised yet.");
    return lang;
  }
  /** The voice to keep, after adding one of the library to the account there. */
  async function native(id: string, owner: unknown, lang: string, accent?: Accent): Promise<string> {
    if (!voiceHost()) throw new Invalid("Voices to choose from aren’t set up here.");
    if ((await list(JUST_ADDED_MS)).some((v) => v.id === id)) return id;
    const shared = (await service.sharedVoices(lang, accent)).voices.find((v) => v.id === id && v.owner === owner);
    if (!shared) throw new Invalid(GONE);
    try {
      return await service.addVoice(shared);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (e.status === 401 || e.status === 403)
        throw new Invalid("Fillament’s key at ElevenLabs may not add voices. Give it the permission “Voices: Write” there, or add the voice yourself at elevenlabs.io.");
      if (e.status < 500 && e.status !== 429) throw new Invalid("ElevenLabs didn’t add that voice: it may be withdrawn, or your plan there has no room for another. Choose another.");
      throw e;
    }
  }
  /** Changes one language (`LearningChange` in lib/schema/voice.ts). */
  async function learn(account: string, change: unknown): Promise<Learning[]> {
    const { set, drop } = (change ?? {}) as { set?: Record<string, unknown>; drop?: unknown };
    if (drop !== undefined) {
      const lang = language(drop);
      return (await document.update(account, (doc) => ({ ...doc, learning: (doc.learning ?? []).filter((l) => l.lang !== lang) }))).learning!;
    }
    const wanted = Learning.safeParse(set).data;
    if (!wanted) throw new Invalid("That isn’t a language to learn.");
    const lang = language(wanted.lang);
    const accent = accentNamed(lang, wanted.accent);
    const voice = wanted.voice && (await native(wanted.voice, set!.owner, lang, accent));
    const next: Learning = { lang, ...(accent && { accent: accent.name }), ...(voice && { voice }) };
    const { learning } = await document.update(account, (doc) => {
      const now = doc.learning ?? [];
      const known = now.some((l) => l.lang === lang);
      if (!known && now.length >= MOST_LANGUAGES) throw new Invalid(`You can have ${MOST_LANGUAGES} languages here. Remove one first.`);
      return { ...doc, learning: known ? now.map((l) => (l.lang === lang ? next : l)) : [...now, next] };
    });
    return learning!;
  }
  /** Voices to choose from for a language: those in the account at ElevenLabs, then
      its library's. */
  async function library(input: { lang?: unknown; accent?: unknown }): Promise<{ voices: LibraryVoice[]; more: boolean }> {
    const lang = language(input.lang);
    if (!voiceHost()) return { voices: [], more: false };
    const accent = accentNamed(lang, input.accent);
    const others = new Set(accentsOf(lang).filter((a) => a !== accent).flatMap((a) => a.find));
    const own = await list(JUST_ADDED_MS);
    const ids = new Set(own.map((v) => v.id));
    const here = own.filter((v) => v.lang === lang && !others.has(v.accent ?? ""));
    const shared = await service.sharedVoices(lang, accent).catch((e) => {
      if (!here.length) throw e;
      // Those in the account do without the library.
      console.error("library", e?.message);
      return { voices: [], more: true };
    });
    return {
      voices: [
        ...here.map((v) => ({ id: v.id, owner: "", name: v.name, accent: v.accent ?? "", about: about(v.about, v.who ?? ""), sample: v.sample, added: true })),
        ...shared.voices.filter((v) => !ids.has(v.id)).map(({ url: _url, full: _full, ...v }) => ({ ...v, added: false })),
      ],
      more: shared.more,
    };
  }
  /** What ElevenLabs has of a voice to hear: of one in the account, or in the
      library for a language. */
  async function sample({ voice, lang, accent }: { voice?: unknown; lang?: unknown; accent?: unknown }): Promise<ArrayBuffer | null> {
    if (!voiceHost()) return null;
    const own = (await list()).find((v) => v.id === voice);
    if (own || !isLanguage(lang)) return service.voiceSample(own);
    return service.voiceSample((await service.sharedVoices(lang, accentNamed(lang, accent))).voices.find((v) => v.id === voice));
  }
  /** Who says a phrase of a language, the first that can: its own voice, or those
      that read replies. ElevenLabs' voices speak every language of its model, and
      one of another language doesn't bring its accent along. */
  async function speaking(account: string, lang: string): Promise<string[]> {
    const [{ voice, spare }, native] = await Promise.all([reading(account), learning(account).then((all) => all.find((l) => l.lang === lang)?.voice)]);
    return [...new Set([...(native ? [native] : []), voice, spare])];
  }
  /** How the account learns a language: as chosen, or as it starts. */
  async function accentFor(account: string, lang: string): Promise<string | undefined> {
    return accentNamed(lang, (await learning(account)).find((l) => l.lang === lang)?.accent)?.name;
  }
  return { settings, reading, learning, learn, library, sample, speaking, accentFor };
}
export type Voices = ReturnType<typeof createVoices>;
