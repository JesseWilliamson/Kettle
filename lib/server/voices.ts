// Which voices read aloud: the one for replies, and one for each language that is
// being learnt, with its accent. Choices of the account, on all its devices, from
// the voices in the account at ElevenLabs and its whole library.
import { Learning } from "@/lib/schema/speech";
import { LibraryQuery, type LibraryPage, type VoiceSettings } from "@/lib/schema/voice";
import { accentsOf, isLanguage, languageName } from "@/lib/speech/languages";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import * as elevenlabs from "./elevenlabs";
import { isVoiceId, Refused, SPARE_VOICE, VOICE } from "./elevenlabs";
import { Invalid, Unavailable } from "./errors";
import { voiceHost } from "./site";

type VoiceDoc = {
  version: 1;
  voice?: string;
  learning?: Learning[];
  /** Languages they don't want to be taught, or have given up, so that no chat offers them. */
  declined?: string[];
};
/** More would be a catalogue. */
const MOST_LANGUAGES = 10;
/** Voices are also added and taken out at ElevenLabs, or by another of our servers. */
const JUST_CHANGED_MS = 15_000;
const GONE = "That voice isn’t available any more. Choose another.";
const UNREACHABLE = "ElevenLabs can’t be reached right now. Try again in a moment.";
/** They read when the chosen one can't. */
const fallbacks = [VOICE, SPARE_VOICE];

/** An error of ElevenLabs in words. `doing`: "add" or "remove", what the key may not do. */
function explain(e: unknown, doing?: "add" | "remove"): never {
  console.error("voices", (e as Error)?.message);
  if (!(e instanceof Refused) || e.status === 429 || e.status >= 500) throw new Unavailable(UNREACHABLE);
  if (!doing) throw new Unavailable("ElevenLabs refused to list its voices. Its key may need the permission “Voices: Read”.");
  if (/permission/.test(e.codes)) throw new Invalid(`Learnbetter’s key at ElevenLabs may not ${doing} voices. Give it the permission “Voices: Write” at elevenlabs.io.`);
  if (doing === "remove") throw new Invalid("ElevenLabs didn’t remove that voice. Try it at elevenlabs.io.");
  if (/add_edit|monthly/.test(e.codes)) throw new Invalid("The plan at ElevenLabs allows no more new voices this month. Choose one under “Yours”.");
  if (/limit/.test(e.codes)) throw new Invalid("The plan at ElevenLabs has no room for another voice. Remove one under “Yours”, then choose this one again.");
  if (/subscription|feature/.test(e.codes)) throw new Invalid("The plan at ElevenLabs doesn’t include voices of the library. Choose one under “Yours”.");
  throw new Invalid("ElevenLabs didn’t add that voice. It may be withdrawn, or the plan there has no room for another: then remove one under “Yours”.");
}

type Service = Pick<typeof elevenlabs, "listVoices" | "libraryPage" | "accentsOf" | "sharedVoice" | "addVoice" | "removeVoice" | "voiceSample">;
export function createVoices({ s3, bucket, service = elevenlabs }: { s3: Storage; bucket: string; service?: Service }) {
  const document = createDocument<VoiceDoc>({ s3, bucket, path: "voice.json", shape: (doc) => ({ ...doc, version: 1 }) });
  const list = service.listVoices;
  /** The chosen one while it is there, else the default, else any. */
  const pick = (ids: string[], chosen?: string) => [chosen, VOICE].find((id) => id && ids.includes(id)) ?? ids[0] ?? VOICE;

  /** The voice to keep, after adding one of the library to the account there. */
  async function added(id: unknown): Promise<string> {
    if (!isVoiceId(id)) throw new Invalid(GONE);
    if ((await list(JUST_CHANGED_MS).catch(explain)).some((v) => v.id === id)) return id;
    const shared = await service.sharedVoice(id, true).catch(explain);
    if (!shared) throw new Invalid(GONE);
    return service.addVoice(shared).catch((e) => explain(e, "add"));
  }
  async function settings(account: string, next?: unknown): Promise<VoiceSettings> {
    if (!voiceHost()) return { voice: "", voices: [] };
    if (next !== undefined) {
      const voice = await added(next);
      await document.update(account, (doc) => ({ ...doc, voice }));
    }
    const [all, doc] = await Promise.all([list(JUST_CHANGED_MS).catch(explain), document.read(account)]);
    return {
      voice: pick(all.map((v) => v.id), doc.voice),
      voices: all.map(({ id, name, about, sample, copied }) => {
        const languages = (doc.learning ?? []).filter((l) => l.voice === id).map((l) => l.lang);
        return { id, name, about, sample, removable: !!copied && !fallbacks.includes(id) && !languages.length, ...(languages.length && { languages }) };
      }),
    };
  }
  /** Takes a voice out of the account at ElevenLabs, to make room. */
  async function remove(account: string, id: unknown): Promise<VoiceSettings> {
    const { voice, voices } = await settings(account);
    const own = voices.find((v) => v.id === id);
    if (own) {
      if (own.id === voice) throw new Invalid("That voice reads your replies. Choose another first.");
      const [lang] = own.languages ?? [];
      if (lang) throw new Invalid(`That voice says your ${languageName(lang)} phrases. Choose another for them first.`);
      if (!own.removable) throw new Invalid("That voice can’t be removed here.");
      await service.removeVoice(own.id).catch((e) => explain(e, "remove"));
    }
    return settings(account);
  }
  /** The voices in the account at ElevenLabs, or nothing when it doesn't say. */
  async function present(chosen?: string) {
    const ids = (within?: number) => list(within).then((voices) => voices.map((v) => v.id), () => undefined);
    const there = await ids();
    // Another of our servers may just have added it.
    return chosen && there && !there.includes(chosen) ? ids(JUST_CHANGED_MS) : there;
  }
  /** For reading a reply. Never fails: the default may work without a list. */
  async function reading(account: string) {
    const chosen = await document.read(account).then((doc) => doc.voice, () => undefined);
    const there = await present(chosen);
    // Stored ones were checked against the list when they were chosen.
    const voice = there ? pick(there, chosen) : (chosen ?? VOICE);
    return { voice, spare: voice === SPARE_VOICE ? VOICE : SPARE_VOICE };
  }

  // Languages being learnt --------------------------------------------------------
  const learning = async (account: string): Promise<Learning[]> => (await document.read(account)).learning ?? [];
  /** What a chat has to know: what they learn, and what they don't want to. */
  const lessons = async (account: string): Promise<{ learning: Learning[]; declined: string[] }> => {
    const { learning = [], declined = [] } = await document.read(account);
    return { learning, declined };
  };
  /** They don't want to be taught it, or not any more. */
  const decline = (account: string, lang: unknown) => {
    const no = language(lang);
    return document.update(account, (doc) => ({ ...doc, learning: (doc.learning ?? []).filter((l) => l.lang !== no), declined: [...(doc.declined ?? []).filter((l) => l !== no), no] }));
  };
  /** The accent of that name, else the one the language starts with. */
  const accentNamed = (lang: string, name?: string) => (accentsOf(lang).find((a) => a.name === name) ?? accentsOf(lang)[0])?.name;
  function language(lang: unknown): string {
    if (!isLanguage(lang)) throw new Invalid("That language can’t be practised yet.");
    return lang;
  }
  /** Changes one language (`LearningChange` in lib/schema/voice.ts). */
  async function learn(account: string, change: unknown): Promise<Learning[]> {
    const { set, drop } = (change ?? {}) as { set?: unknown; drop?: unknown };
    if (drop !== undefined) {
      const lang = language(drop);
      return (await document.update(account, (doc) => ({ ...doc, learning: (doc.learning ?? []).filter((l) => l.lang !== lang) }))).learning!;
    }
    const wanted = Learning.safeParse(set).data;
    if (!wanted) throw new Invalid("That isn’t a language to learn.");
    const lang = language(wanted.lang);
    if (wanted.voice && !voiceHost()) throw new Invalid("Voices to choose from aren’t set up here.");
    const chosen = wanted.voice && (await added(wanted.voice));
    const { learning } = await document.update(account, (doc) => {
      const now = doc.learning ?? [];
      const before = now.find((l) => l.lang === lang);
      if (!before && now.length >= MOST_LANGUAGES) throw new Invalid(`You can have ${MOST_LANGUAGES} languages here. Remove one first.`);
      const accent = accentNamed(lang, wanted.accent ?? before?.accent);
      // A voice was chosen for its accent, so another accent needs another voice.
      const voice = chosen || (before?.accent === accent ? before?.voice : undefined);
      const next: Learning = { ...before, ...wanted, lang, accent, voice, since: before?.since ?? wanted.since ?? new Date().toISOString().slice(0, 10) };
      if (!next.goal) delete next.goal;
      return { ...doc, learning: before ? now.map((l) => (l === before ? next : l)) : [...now, next], ...(doc.declined && { declined: doc.declined.filter((l) => l !== lang) }) };
    });
    return learning!;
  }
  /** Who says a phrase of a language, the first that can: its own voice, or those
      that read replies. ElevenLabs' voices speak every language of its model, and
      one of another language doesn't bring its accent along. One that is gone isn't
      asked: each time would use up a pass, though another has said the phrase already. */
  async function speaking(account: string, lang: string): Promise<string[]> {
    const own = (await learning(account)).find((l) => l.lang === lang)?.voice;
    const [{ voice, spare }, there] = await Promise.all([reading(account), present(own)]);
    return [...new Set([...(own && (!there || there.includes(own)) ? [own] : []), voice, spare])];
  }
  /** How the account learns a language: as chosen, or as it starts. */
  const accentFor = async (account: string, lang: string): Promise<string | undefined> => accentNamed(lang, (await learning(account)).find((l) => l.lang === lang)?.accent);

  /** A page of ElevenLabs' library. */
  async function library(input: unknown): Promise<LibraryPage> {
    const query = LibraryQuery.safeParse(input).data;
    if (!query) throw new Invalid("That isn’t a search for voices.");
    if (!voiceHost()) return { voices: [], total: 0, more: false, accents: [] };
    const [found, accents] = await Promise.all([
      service.libraryPage(query).catch(explain),
      // The voices do without that filter.
      service.accentsOf(query.language).catch(() => []),
    ]);
    return { ...found, voices: found.voices.map(({ id, name, about, sample }) => ({ id, name, about, sample })), accents };
  }
  /** What ElevenLabs has to hear of a voice, in the account there or in the library. */
  async function sample({ voice }: { voice?: unknown }): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!voiceHost() || !isVoiceId(voice)) return null;
    const own = (await list().catch(() => [])).find((v) => v.id === voice);
    return service.voiceSample(own ?? (await service.sharedVoice(voice).catch(explain))).catch(explain);
  }
  return { settings, remove, reading, learning, lessons, learn, decline, speaking, accentFor, library, sample };
}
export type Voices = ReturnType<typeof createVoices>;
