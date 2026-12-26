import { expect, test } from "vitest";
import { createHearing, createOverhearing } from "./hearing";
import { createResampler } from "./pcm";
import { bestVoice } from "./browser-voice";
import { insert, isEcho, unfinished } from "./words";

test("dictated words go where the caret is", () => {
  expect(insert("", 0, 0, " Hello. ")).toEqual({ text: "Hello.", caret: 6 });
  expect(insert("Why is it", 6, 6, "really")).toEqual({ text: "Why is really it", caret: 13 });
  expect(insert("a (b) c", 3, 4, "x")).toEqual({ text: "a (x) c", caret: 4 });
  expect(insert("End", 3, 3, "")).toEqual({ text: "End", caret: 3 });
});

test("someone who is still thinking isn't cut short", () => {
  for (const text of ["It doubles because", "um", "The period, um.", "so the first one is", "Because...", "wait"]) expect(unfinished(text), text).toBe(true);
  for (const text of ["It doubles.", "yes", "I think so.", "It is four times.", "B", "because it is longer"]) expect(unfinished(text), text).toBe(false);
});

test("the page's own voice isn't taken for an answer", () => {
  const read = "The period depends on the length of the pendulum, not on its mass.";
  expect(isEcho("depends on the length of the pendulum", read)).toBe(true);
  expect(isEcho("wait does the mass matter at all", read)).toBe(false);
  expect(isEcho("the period", read), "too short to tell").toBe(false);
});

/** Runs levels, [decibels, milliseconds] each, through and says when. */
function play(hear: (db: number, at: number) => boolean, parts: [number, number][]) {
  let at = 0;
  const when: number[] = [];
  for (const [db, ms] of parts) for (const end = at + ms; at < end; at += 50) if (hear(db + (at % 100 ? 1 : -1), at)) when.push(at);
  return { when, at };
}

test("a voice is told from the room, whether that is quiet or not", () => {
  for (const [room, voice] of [[-65, -35], [-45, -28]]) {
    const h = createHearing();
    const { when, at } = play((db, t) => h.hear(db, t), [[room, 2000], [voice, 1000], [room, 1000]]);
    expect(when).toHaveLength(1);
    expect(when[0]).toBeGreaterThanOrEqual(2100);
    expect(when[0]).toBeLessThan(2300);
    expect(h.quietFor(at)).toBeGreaterThan(900);
  }
});
test("a click isn't a voice, and a fan that starts is soon part of the room", () => {
  const h = createHearing();
  expect(play((db, t) => h.hear(db, t), [[-65, 2000], [-20, 100], [-65, 1000]]).when).toEqual([]);
  const fan = createHearing();
  const { at } = play((db, t) => fan.hear(db, t), [[-65, 1000], [-45, 9000]]);
  expect(fan.quietFor(at)).toBeGreaterThan(1700);
});
test("its own echo doesn't interrupt it, someone louder does", () => {
  const o = createOverhearing();
  o.begin(0);
  expect(play((db, t) => o.hear(db, t), [[-60, 200], [-40, 1000], [-58, 200], [-39, 3000]]).when).toEqual([]);
  const over = createOverhearing();
  over.begin(0);
  const { when } = play((db, t) => over.hear(db, t), [[-60, 200], [-40, 2000], [-22, 600]]);
  expect(when[0]).toBeGreaterThan(2200);
  expect(when[0]).toBeLessThan(2700);
});

test("sound is brought to 16 kHz without gaps between its pieces", () => {
  for (const rate of [48_000, 44_100, 22_050, 8_000]) {
    const resample = createResampler(rate);
    const out: number[] = [];
    const tone = (i: number) => Math.sin((2 * Math.PI * 200 * i) / rate);
    const pieces = Math.floor(rate / 441);
    for (let i = 0; i < pieces * 441; i += 441) out.push(...resample(Float32Array.from({ length: 441 }, (_, k) => tone(i + k))));
    expect(Math.abs(out.length - (pieces * 441 * 16_000) / rate), String(rate)).toBeLessThan(5);
    const jump = Math.max(...out.slice(1).map((v, i) => Math.abs(v - out[i])));
    expect(jump, String(rate)).toBeLessThan(0.17);
  }
});

test("the best voice is on the device, for the language, and no joke", () => {
  const v = (name: string, lang: string, localService: boolean) => ({ name, lang, localService, default: false });
  const all = [v("Google US English", "en-US", false), v("Zarvox", "en-US", true), v("Samantha", "en-US", true), v("Karen (Enhanced)", "en-AU", true), v("Anna", "de-DE", true)];
  expect(bestVoice(all, "en-AU")?.name).toBe("Karen (Enhanced)");
  expect(bestVoice(all, "en-US")?.name).toBe("Karen (Enhanced)");
  expect(bestVoice(all, "de")?.name).toBe("Anna");
  expect(bestVoice([all[0]], "en-AU")?.name).toBe("Google US English");
  expect(bestVoice(all, "fr")).toBeUndefined();
});
