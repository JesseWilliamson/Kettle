// Which voice reads aloud: a choice of the account, on all its devices.
import type { VoiceSettings } from "@/lib/schema/voice";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { listVoices, SPARE_VOICE, VOICE } from "./elevenlabs";
import { Invalid } from "./errors";
import { voiceHost } from "./site";

type VoiceDoc = { version: 1; voice?: string };

export function createVoices({ s3, bucket, list = listVoices }: { s3: Storage; bucket: string; list?: typeof listVoices }) {
  const document = createDocument<VoiceDoc>({ s3, bucket, path: "voice.json", shape: (doc) => ({ ...doc, version: 1 }) });
  /** The chosen one while it is there, else the default, else any. */
  const pick = (ids: string[], chosen?: string) => [chosen, VOICE].find((id) => id && ids.includes(id)) ?? ids[0] ?? VOICE;

  async function settings(account: string, next?: unknown): Promise<VoiceSettings> {
    if (!voiceHost()) return { voice: "", voices: [] };
    const voices = (await list()).map(({ id, name, about, sample }) => ({ id, name, about, sample }));
    const ids = voices.map((v) => v.id);
    if (next !== undefined && !ids.includes(next as string)) throw new Invalid("That voice isn’t available any more. Choose another.");
    const { voice } = next === undefined ? await document.read(account) : await document.update(account, (doc) => ({ ...doc, voice: next as string }));
    return { voice: pick(ids, voice), voices };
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
  return { settings, reading };
}
