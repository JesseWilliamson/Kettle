// The languages that can be practised aloud: the 35 of Pronunciada. ElevenLabs
// speaks all of them too. The accents are those Pronunciada judges by, the first
// being the one a language starts with: a voice with another one would teach
// sounds that then score badly. `find` is what the owners of ElevenLabs' voices
// label that accent with, and `said` what they call it in the description.
// `judged` is there where Pronunciada doesn't know an accent: the one it goes by.
export type Accent = { name: string; find: string[]; said?: string; judged?: string };
type Language = { name: string; accents?: Accent[]; /** Tones tell its words apart. */ tones?: true };

const LANGUAGES: Record<string, Language> = {
  ar: { name: "Arabic", accents: [{ name: "Modern Standard", find: ["modern standard"] }] },
  bg: { name: "Bulgarian" },
  ca: { name: "Catalan" },
  cs: { name: "Czech" },
  da: { name: "Danish" },
  de: { name: "German" },
  el: { name: "Greek" },
  en: { name: "English", accents: [{ name: "American", find: ["american"] }] },
  es: {
    name: "Spanish",
    accents: [
      { name: "Latin American", find: ["latin american", "mexican", "colombian"] },
      { name: "European", find: ["peninsular"], judged: "Latin American" },
    ],
  },
  fi: { name: "Finnish" },
  fil: { name: "Filipino" },
  fr: { name: "French" },
  he: { name: "Hebrew" },
  hi: { name: "Hindi" },
  hr: { name: "Croatian" },
  hu: { name: "Hungarian" },
  id: { name: "Indonesian" },
  it: { name: "Italian" },
  ja: { name: "Japanese" },
  ko: { name: "Korean" },
  ms: { name: "Malay" },
  nb: { name: "Norwegian" },
  nl: { name: "Dutch" },
  pl: { name: "Polish" },
  pt: { name: "Portuguese", accents: [{ name: "Brazilian", find: ["brazilian"] }] },
  ro: { name: "Romanian" },
  ru: { name: "Russian" },
  sk: { name: "Slovak" },
  sv: { name: "Swedish" },
  sw: { name: "Swahili" },
  th: { name: "Thai", tones: true },
  tr: { name: "Turkish" },
  uk: { name: "Ukrainian" },
  vi: {
    name: "Vietnamese",
    tones: true,
    accents: [
      { name: "Hanoi", find: ["northern"], said: "hanoi" },
      { name: "Saigon", find: ["southern"], said: "saigon" },
      { name: "Huế", find: ["central"], said: "huế", judged: "Saigon" },
    ],
  },
  zh: { name: "Mandarin Chinese", tones: true, accents: [{ name: "Standard", find: ["beijing mandarin", "standard"] }] },
};

/** Vietnamese first, the others by name. */
export const languages: string[] = Object.keys(LANGUAGES).sort((a, b) => Number(b === "vi") - Number(a === "vi") || LANGUAGES[a].name.localeCompare(LANGUAGES[b].name));
const own = (code: string): Language | undefined => (Object.hasOwn(LANGUAGES, code) ? LANGUAGES[code] : undefined);
export const isLanguage = (code: unknown): code is string => typeof code === "string" && !!own(code);
/** In English, for the page and the teacher. */
export function languageName(code: string): string {
  const known = own(code)?.name;
  if (known) return known;
  try {
    return new Intl.DisplayNames("en", { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}
export const accentsOf = (code: string): Accent[] => own(code)?.accents ?? [];
export const hasTones = (code: string): boolean => !!own(code)?.tones;
/** The accent it is taught in until another one is chosen. */
export const firstAccent = (code: string): string | undefined => accentsOf(code)[0]?.name;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** What people call an accent, besides its name and the labels of its voices. Without marks. */
const CALLED: Record<string, Record<string, string[]>> = {
  es: { "Latin American": ["latin america", "mexico"], European: ["spain", "castilian"] },
  vi: { Hanoi: ["north", "ha noi", "mien bac"], Saigon: ["south", "sai gon", "mien nam", "ho chi minh", "hcm"], Huế: ["mien trung"] },
};
/** The accent somebody means: "Saigon", "southern", "miền Nam", "TP.HCM". */
export const accentCalled = (code: string, text: string): string | undefined =>
  accentsOf(code).find(({ name, find }) => [name, ...find, ...(CALLED[code]?.[name] ?? [])].some((called) => plain(text).includes(plain(called))))?.name;

/** What people call a language, in English and in itself. */
const names = new Map(
  languages.map((lang) => {
    let own = "";
    try {
      own = new Intl.DisplayNames(lang, { type: "language" }).of(lang) ?? "";
    } catch {}
    const words = [...new Set([languageName(lang).split(" ").at(-1)!, ...(lang === "zh" ? ["Mandarin"] : []), own])].filter((name) => name.length > 1);
    return [lang, new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.map((w) => w.replace(/[^\p{L}\p{M}\s]/gu, ".")).join("|")})(?![\\p{L}\\p{M}])`, "iu")];
  }),
);
/** The languages that a text names. */
export const languagesNamed = (text: string): string[] => languages.filter((lang) => names.get(lang)!.test(text));
