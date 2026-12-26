// Passes for ElevenLabs, which turns speech into text and reads aloud. The key
// stays here. The page gets a pass that opens one connection, for one of the
// two, and says nothing about who asked. It is void after its use or 15 minutes.
// https://elevenlabs.io/docs/api-reference/single-use/create
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

/** What a pass is for, and the longest its connection may last (seconds). */
const kinds = {
  hear: "realtime_scribe?max_session_duration_seconds=600",
  // Not in their reference, which names tts_websocket; that one is refused.
  speak: "ttd_websocket",
};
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

export async function voicePass(use: VoiceUse): Promise<{ token: string }> {
  const r = await fetch("https://api.elevenlabs.io/v1/single-use-token/" + kinds[use], {
    method: "POST",
    headers: { "xi-api-key": await key() },
    signal: AbortSignal.timeout(10_000),
  });
  // Only the number: what they answer could repeat the request.
  if (!r.ok) throw Error("ElevenLabs gave no pass: " + r.status);
  const { token } = await r.json();
  if (typeof token !== "string" || !token) throw Error("ElevenLabs gave no pass");
  return { token };
}
