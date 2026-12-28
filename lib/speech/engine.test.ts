// The real judge, on a recording. It needs files that aren't in the repository:
// model.onnx, pronunciada-fr.bin, fr.wav (mono, 16 kHz) and fr.target.json from
// Pronunciada's page, in the folder SPEECH_TEST_FILES (cloud/SPEECH.md).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createScorer } from "pronunciada";
import { expect, test } from "vitest";
import { Reading } from "@/lib/schema/speech";
import { readingOf } from "./reading";

const folder = process.env.SPEECH_TEST_FILES ?? "";
const file = (name: string) => new Uint8Array(readFileSync(join(folder, name)));

test.skipIf(!folder || !existsSync(join(folder, "model.onnx")))("a good reading is told from another text", { timeout: 60_000 }, async () => {
  const scorer = await createScorer({ lang: "fr", model: file("model.onnx"), bundle: file("pronunciada-fr.bin") });
  const wav = file("fr.wav");
  const view = new DataView(wav.buffer, wav.byteOffset);
  expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, 16_000, 16]);
  const samples = Float32Array.from({ length: (wav.length - 44) >> 1 }, (_, i) => view.getInt16(44 + 2 * i, true) / 32768);
  const target = JSON.parse(readFileSync(join(folder, "fr.target.json"), "utf8"));
  const about = { seconds: samples.length / 16_000, judge: "pronunciada", lang: "fr" };
  const good = readingOf(scorer.score(samples, target), about);
  Reading.parse(good);
  expect(good.prob).toBeGreaterThan(0.9);
  expect(good.words).toHaveLength(target.words.length);
  expect(good.words.every((w, i) => w.end > w.start && (!i || w.start >= good.words[i - 1].start))).toBe(true);
  const other = readingOf(scorer.score(samples, { ...target, words: [...target.words].reverse() }), about);
  Reading.parse(other);
  expect(other.prob).toBeLessThan(0.3);
  scorer.free();
});
