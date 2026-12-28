// Every sound a tile can show, in the order in which somebody should listen
// through them: Vietnamese, its tones, then the rest by how often it comes up.
// Only for the lab (cloud/LAB.md) and for tests, so nothing else imports it.
import inventory from "./inventory.json" with { type: "json" };
import { type About, aboutSound, aboutTones, type Plays, recordingOf } from "./index";
import { vowel } from "./features";
import { partsOf } from "./parts";
import { vietnamese } from "./vietnamese";
import { languageName } from "../languages";
import { tone } from "../tones";

/** How often each came up in some 400 sentences, by language ("vi Hanoi", "fr"). */
export const counts = inventory as Record<string, Record<string, number>>;

export type Entry = {
  /** Changes when what plays does, so that an old verdict doesn't stand for a new sound. */
  id: string;
  unit: string;
  lang: string;
  accent?: string;
  group: string;
  /** Such as "Saigon, after the vowel". */
  where: string;
  about: About;
};
const playing = (plays?: Plays) => (!plays ? "" : "signs" in plays ? plays.signs.map((s) => recordingOf(s)!.file).join("+") + (plays.cut ?? "") : "hums" in plays ? plays.hums.map((h) => h.vowels.join("") + JSON.stringify(h.curve)).join("+") : "word " + plays.word);
const ACCENTS = ["Hanoi", "Saigon"];

export function everySound(): Entry[] {
  const all: Entry[] = [];
  const add = (entry: Omit<Entry, "id">) => {
    // The same card in both accents is listed once.
    const same = all.find((e) => e.lang === entry.lang && e.unit === entry.unit && JSON.stringify(e.about) === JSON.stringify(entry.about));
    if (same) same.where = same.where.replace(/^Hanoi(?! and)/, "Hanoi and " + entry.accent);
    else all.push({ ...entry, id: [entry.lang, entry.accent, entry.where, entry.unit, playing(entry.about.plays)].join("|") });
  };
  const place = (unit: string, end: boolean) => (vowel(partsOf(unit).base[0]) ? "" : end ? ", after the vowel" : ", before the vowel");
  for (const end of [false, true])
    for (const accent of ACCENTS)
      for (const unit of Object.keys(counts["vi " + accent])) {
        if ((end && vowel(partsOf(unit).base[0])) || !vietnamese(unit, { accent, end })) continue;
        add({ unit, lang: "vi", accent, group: "Vietnamese", where: accent + place(unit, end), about: aboutSound(unit, { lang: "vi", accent, end }) });
      }
  // Vowels come up most, so they'd stand between the consonants.
  all.sort((a, b) => Number(!!vowel(partsOf(a.unit).base[0])) - Number(!!vowel(partsOf(b.unit).base[0])));
  for (const accent of ACCENTS)
    for (const stopped of [false, true])
      for (const key of stopped ? ["sắc", "nặng"] : ["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng"]) {
        const found = tone(key, "vi", { accent, stopped })!;
        add({ unit: key + (stopped ? " p" : ""), lang: "vi", accent, group: "Tones of Vietnamese", where: accent + (stopped ? ", before p, t, c, ch" : ""), about: aboutTones([found], { lang: "vi", accent }) });
      }
  const total = new Map<string, { n: number; langs: [lang: string, n: number][] }>();
  for (const [name, units] of Object.entries(counts)) {
    if (name.startsWith("vi ")) continue;
    for (const [unit, n] of Object.entries(units)) {
      const now = total.get(unit) ?? { n: 0, langs: [] };
      total.set(unit, { n: now.n + n, langs: [...now.langs, [name, n]] });
    }
  }
  const heard = new Set(all.map((e) => playing(e.about.plays)));
  const rest = [...total].sort((a, b) => b[1].n - a[1].n).map(([unit, { langs }]): Omit<Entry, "id"> => {
    const [[lang], ...others] = langs.sort((a, b) => b[1] - a[1]);
    return { unit, lang, group: "Other languages", where: [lang, ...others.slice(0, 2).map(([l]) => l)].map(languageName).join(", ") + (others.length > 2 ? " and " + (others.length - 2) + " more" : ""), about: aboutSound(unit, { lang }) };
  });
  for (const entry of rest) {
    const sound = playing(entry.about.plays);
    // Long and short ones have the same recording: once is enough.
    if (!sound || heard.has(sound)) continue;
    heard.add(sound);
    add(entry);
  }
  for (const key of ["1", "2", "3", "4", "5"]) add({ unit: key, lang: "zh", group: "Tones of Mandarin", where: "Mandarin", about: aboutTones([tone(key, "zh")!], { lang: "zh" }) });
  for (const entry of rest) if (!entry.about.plays) add({ ...entry, group: "Without a recording" });
  return all;
}
