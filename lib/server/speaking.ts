// Says a phrase of a language that is being learnt, in the voice chosen for it
// (voices.ts). ElevenLabs makes it once and gets nothing but its words; the sound
// is kept for the account, so hearing it again costs nothing (cloud/VOICE.md).
import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { Phrase } from "@/lib/schema/speech";
import { isLanguage } from "@/lib/speech/languages";
import type { Storage } from "./clients";
import { PHRASE_MODEL, Refused, speech } from "./elevenlabs";
import { Invalid } from "./errors";
import { LONGEST_PHRASE, type createUsage } from "./usage";
import type { Voices } from "./voices";

/** What somebody listens to in a lesson can be longer than what they say (writing.ts). */
const Heard = Phrase.extend({ text: z.string().trim().min(1).max(LONGEST_PHRASE) });
/** ElevenLabs reads brackets as directions, slashes as phonetic spelling and tags
    as pauses. */
export const sayable = (text: string) =>
  text.toWellFormed().normalize("NFC").replace(/[[\]{}<>/\\|*_`#]+/g, " ").replace(/\s+/g, " ").trim();
/** The voice is gone or not for this plan, and another may do. The rest is about
    the key (401) or passes (429, 5xx). */
const another = (e: unknown) => e instanceof Refused && e.status < 500 && e.status !== 401 && e.status !== 429;

export function createSpeaking({ s3, bucket, voices, usage, say = speech }: {
  s3: Storage;
  bucket: string;
  voices: Pick<Voices, "speaking">;
  usage: Pick<ReturnType<typeof createUsage>, "startVoice" | "settleVoice">;
  say?: typeof speech;
}) {
  const key = (account: string, voice: string, lang: string, words: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return `v2/speech/${account}/${createHash("sha256").update(JSON.stringify([PHRASE_MODEL, voice, lang, words])).digest("hex")}.mp3`;
  };
  async function kept(Key: string): Promise<Buffer | undefined> {
    try {
      const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
      return Buffer.from(await Body!.transformToByteArray());
    } catch (e: any) {
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return;
      throw e;
    }
  }
  async function make(account: string, Key: string, voice: string, lang: string, words: string): Promise<Buffer> {
    const id = await usage.startVoice(account, "phrase");
    const settle = (amount: number) => usage.settleVoice(account, [{ id, amount }]).catch(() => {});
    const sound = await say(voice, lang, words).catch(async (e) => {
      // One that came too late was made all the same, and is on the bill.
      await settle(e?.name === "TimeoutError" ? words.length : 0);
      throw e;
    });
    await settle(words.length);
    // Without a copy it is only paid for again.
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: sound, ContentType: "audio/mpeg" })).catch((e) => console.error("speech", e?.name));
    return sound;
  }
  /** Those on their way: the card asks for what a click on the phrase asked for too. */
  const making = new Map<string, Promise<Buffer>>();

  /** A phrase as MP3. */
  return async function spoken(account: string, input: unknown): Promise<Buffer> {
    const phrase = Heard.safeParse(input).data;
    const words = sayable(phrase?.text ?? "");
    if (!phrase || !isLanguage(phrase.lang) || !/[\p{L}\p{N}]/u.test(words)) throw new Invalid("This can’t be read aloud.");
    let refused: unknown;
    for (const voice of await voices.speaking(account, phrase.lang)) {
      const Key = key(account, voice, phrase.lang, words);
      try {
        const sound = await kept(Key);
        if (sound) return sound;
        if (!making.has(Key)) making.set(Key, make(account, Key, voice, phrase.lang, words).finally(() => making.delete(Key)));
        return await making.get(Key)!;
      } catch (e) {
        if (!another(e)) throw e;
        refused = e;
      }
    }
    throw refused;
  };
}
