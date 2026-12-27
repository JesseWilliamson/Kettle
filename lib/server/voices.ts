// Which voice reads replies aloud: a choice of the account, on all its devices.
import type { VoiceSettings } from "@/lib/schema/voice";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import * as elevenlabs from "./elevenlabs";
import { SPARE_VOICE, VOICE } from "./elevenlabs";
import { Invalid } from "./errors";
import { voiceHost } from "./site";

/** Accounts that learnt a language here have a `learning` beside these. It is left alone. */
type VoiceDoc = { version: 1; voice?: string };
/** More would be a catalogue. */
const MOST_VOICES = 12;
const GONE = "That voice isn’t available any more. Choose another.";

export function createVoices({ s3, bucket, service = elevenlabs }: { s3: Storage; bucket: string; service?: Pick<typeof elevenlabs, "listVoices" | "voiceSample"> }) {
  const document = createDocument<VoiceDoc>({ s3, bucket, path: "voice.json", shape: (doc) => ({ ...doc, version: 1 }) });
  const list = service.listVoices;
  /** The chosen one while it is there, else the default, else any. */
  const pick = (ids: string[], chosen?: string) => [chosen, VOICE].find((id) => id && ids.includes(id)) ?? ids[0] ?? VOICE;

  async function settings(account: string, next?: unknown): Promise<VoiceSettings> {
    if (!voiceHost()) return { voice: "", voices: [] };
    const [all, doc] = await Promise.all([list(), document.read(account)]);
    if (next !== undefined && !all.some((v) => v.id === next)) throw new Invalid(GONE);
    const { voice } = next === undefined ? doc : await document.update(account, (doc) => ({ ...doc, voice: next as string }));
    const voices = all.slice(0, MOST_VOICES);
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

  /** What ElevenLabs has to hear of a voice in the account there. */
  async function sample({ voice }: { voice?: unknown }): Promise<ArrayBuffer | null> {
    if (!voiceHost()) return null;
    return service.voiceSample((await list()).find((v) => v.id === voice));
  }
  return { settings, reading, sample };
}
export type Voices = ReturnType<typeof createVoices>;
