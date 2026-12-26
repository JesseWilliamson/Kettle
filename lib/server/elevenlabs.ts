// ElevenLabs, which turns speech into text and reads aloud. The key stays here:
// the page never gets it, only a list of voices and passes. A pass opens one
// connection, for one of the two, and says nothing about who asked. It is void
// after its use or 15 minutes.
// https://elevenlabs.io/docs/api-reference/single-use/create
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import type { VoiceChoice } from "@/lib/schema/voice";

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
/** More would be a catalogue. */
const MOST_VOICES = 12;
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

async function ask(path: string, method: "GET" | "POST") {
  const r = await fetch("https://api.elevenlabs.io/v1/" + path, { method, headers: { "xi-api-key": await key() }, signal: AbortSignal.timeout(10_000) });
  // Only the number: what they answer could repeat the request.
  if (!r.ok) throw Error("ElevenLabs refused " + path.split(/[/?]/)[0] + ": " + r.status);
  return r.json();
}

type Voice = VoiceChoice & { url?: string };
let voices: { list: Promise<Voice[]>; at: number } | undefined;
const capital = (s: string) => s.replace(/^\p{L}/u, (c) => c.toUpperCase());
/** The voices that were added to the account at ElevenLabs, the default first. */
export function listVoices(): Promise<Voice[]> {
  if (voices && Date.now() - voices.at < VOICES_MS) return voices.list;
  const before = voices?.list;
  const list = ask("voices", "GET").then(
    ({ voices }: { voices: any[] }) =>
      voices
        .filter((v) => /^[A-Za-z0-9]{10,40}$/.test(v?.voice_id) && typeof v.name === "string")
        // The premade ones end this year, and a withdrawn one has a date.
        .filter((v) => v.category !== "premade" && !((v.sharing?.disable_at_unix ?? Infinity) * 1000 < Date.now()))
        .sort((a, b) => Number(b.voice_id === VOICE) - Number(a.voice_id === VOICE))
        .slice(0, MOST_VOICES)
        .map((v): Voice => {
          // "Adam Tyler - Friendly Explainer"
          const [name, ...title] = v.name.split(/\s+[-–—]\s+/);
          const accent = v.labels?.accent && String(v.labels.accent).split(" ").map(capital).join(" ").replace(/^U[sk]\b/, (c) => c.toUpperCase()) + " accent";
          const url = typeof v.preview_url === "string" && v.preview_url.startsWith("https://") ? v.preview_url : undefined;
          return { id: v.voice_id, name: name.slice(0, 60), about: [capital(title.join(", ").toLowerCase()), accent].filter(Boolean).join(" · ").slice(0, 120), sample: !!url, url };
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
export const forgetVoices = () => (voices = undefined);

/** The sample ElevenLabs has of a voice: it costs nothing. */
export async function voiceSample(id: string): Promise<ArrayBuffer | null> {
  const url = (await listVoices()).find((v) => v.id === id)?.url;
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
