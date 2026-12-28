// The sounds of a phrase, which the judge in the browser compares a recording
// with. Python works them out (cloud/sounds), once for each phrase: they are kept
// for everyone, under a key that only the phrase itself gives. The text is
// somebody's own, so it is never logged. See cloud/SPEECH.md.
import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { JUDGED, PRONUNCIADA, type Target } from "@/lib/speech/judged";
import type { Clients, Storage } from "./clients";
import { Invalid, Unavailable } from "./errors";
import { services } from "./services";

/** Longer ones aren't said in one go. Phrase in lib/schema/speech.ts has the same. */
const MOST_CHARACTERS = 200;
/** As many as a Reading holds. */
const MOST_WORDS = 60;
const KEPT = 500;
/** Part of the key: raise it when the same phrase gives other sounds than before. */
const RULES = "1";

/** Which sounds come first. The rules for Vietnamese know two: Hanoi's, unless a
    southern accent is asked for. Saigon's are accepted then as well, and the
    other way round. Huế's are far nearer to Saigon's: một ends in [k], trà and sao
    are curled. No other language has a choice. */
export const orderOf = (lang: string, accent = "") => (lang === "vi" && !/s[aà]i\s?g[oò]n|ho chi minh|hồ chí minh|south|miền nam|hu[eế]|central|miền trung/i.test(accent) ? "north" : "");

export type SoundsRequest = { text: string; lang: string; accent: string };
/** What cloud/sounds/sounds.py answers. `missing`: a package it needs for this language. */
export type SoundsAnswer = { target: Target } | { error: "unreadable" | "missing" | "failed" };

export function createSounds({ s3, bucket, read, own = () => false }: {
  s3: Storage;
  bucket: string;
  read: Clients["sounds"];
  /** Someone's own rules, which can change at any time: nothing is stored. */
  own?: () => boolean;
}) {
  const kept = new Map<string, Promise<Target>>();
  async function stored(Key: string): Promise<Target | undefined> {
    try {
      const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key }));
      return JSON.parse(await Body!.transformToString());
    } catch (e: any) {
      // Without it they are worked out again.
      if (e?.name !== "NoSuchKey") console.error("sounds", e?.name);
    }
  }
  async function work(request: SoundsRequest, key: string): Promise<Target> {
    const Key = "v2/sounds/" + key + ".json";
    const before = own() ? undefined : await stored(Key);
    if (before) return before;
    if (!read) throw new Unavailable("Judging how something is said isn’t set up here yet.");
    const answer = await read(request);
    if ("error" in answer) {
      if (answer.error === "unreadable") throw new Invalid("There’s nothing in that to say aloud.");
      throw new Unavailable("The sounds of that phrase couldn’t be worked out. Try again in a moment.");
    }
    const { target } = answer;
    // Words it has no sounds for are left out, and would never be judged.
    const lost = (target.warnings ?? []).flatMap((w) => /^no_pron:(.*\p{L}.*)$/su.exec(w)?.[1] ?? []);
    if (lost.length) throw new Invalid(`“${lost[0]}” can’t be read aloud in that language. Write it the way it is said.`);
    if (target.words.length > MOST_WORDS) throw new Invalid(`That’s too long to say in one go. Keep it under ${MOST_WORDS} words.`);
    if (!own()) await s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: JSON.stringify(target), ContentType: "application/json" })).catch((e) => console.error("sounds", e?.name));
    return target;
  }

  /** Throws Invalid when the text can't be read aloud, and Unavailable when that
      can't be found out now. Both have words for the person. */
  return function sounds(lang: string, accent: string | undefined, text: string): Promise<Target> {
    if (!JUDGED.includes(lang)) return Promise.reject(new Invalid("How that language is said can’t be judged."));
    const said = text.toWellFormed().normalize("NFC").replace(/[\p{Cc}\s]+/gu, " ").trim();
    if (!said) return Promise.reject(new Invalid("There’s nothing in that to say aloud."));
    if (said.length > MOST_CHARACTERS) return Promise.reject(new Invalid(`That’s too long to say in one go. Keep it under ${MOST_CHARACTERS} characters.`));
    const request = { text: said, lang, accent: orderOf(lang, accent) };
    const key = createHash("sha256").update(JSON.stringify([RULES, PRONUNCIADA, lang, request.accent, said])).digest("hex");
    const known = kept.get(key);
    kept.delete(key);
    const target = known ?? work(request, key);
    kept.set(key, target);
    if (!known) target.catch(() => kept.get(key) === target && kept.delete(key));
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    return target;
  };
}

/** The sounds of a text in one of the languages that can be judged. */
export const sounds = (lang: string, accent: string | undefined, text: string) => services().sounds(lang, accent, text);
