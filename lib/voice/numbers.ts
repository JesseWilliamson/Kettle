// Numbers, money, dates, units and abbreviations in words, for reading aloud:
// voices made for speed read "$1,000,000" or "3 km/h" badly. Digits inside
// a name, as in "H2O" or "v4.2", stay as they are.

const ones = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const tens = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const scales = ["", " thousand", " million", " billion", " trillion"];
const months = "January February March April May June July August September October November December".split(" ");
const ORDINAL: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };

function under1000(n: number): string {
  if (n < 20) return ones[n];
  if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? "-" + ones[n % 10] : "");
  return ones[Math.floor(n / 100)] + " hundred" + (n % 100 ? " and " + under1000(n % 100) : "");
}
const digits = (s: string) => [...s].map((d) => ones[Number(d)]).join(" ");
/** 1234 or 1,234 or 3.14, without a sign. */
export function cardinal(written: string): string {
  const [whole, part] = written.replace(/,/g, "").split(".");
  // Too long to be a quantity, or a code.
  if (whole.length > 15 || (whole.length > 1 && whole[0] === "0")) return digits(whole) + (part ? " point " + digits(part) : "");
  let n = Number(whole);
  if (!n) return "zero" + (part ? " point " + digits(part) : "");
  const groups: string[] = [];
  for (const scale of scales) {
    if (n % 1000) groups.unshift((!scale && n % 1000 < 100 && Number(whole) > 1000 ? "and " : "") + under1000(n % 1000) + scale);
    n = Math.floor(n / 1000);
  }
  return groups.join(" ") + (part ? " point " + digits(part) : "");
}
export const ordinal = (n: number | string) =>
  cardinal(String(n)).replace(/[a-z]+$/, (last) => ORDINAL[last] ?? (last.endsWith("y") ? last.slice(0, -1) + "ieth" : last + "th"));
export function year(n: number): string {
  if (n < 1100 || (n >= 2000 && n < 2010)) return cardinal(String(n));
  const [century, rest] = [Math.floor(n / 100), n % 100];
  return under1000(century) + " " + (!rest ? "hundred" : rest < 10 ? "oh " + ones[rest] : under1000(rest));
}
/** 1/2 or 3/4. Others are said with "over". */
export function fraction(top: string, bottom: string): string {
  const [a, b] = [Number(top), Number(bottom)];
  if (a < 1 || a > 9 || b < 2 || b > 10 || a >= b) return cardinal(top) + " over " + cardinal(bottom);
  const part = b === 2 ? "half" : b === 4 ? "quarter" : ordinal(b);
  return ones[a] + " " + (a === 1 ? part : b === 2 ? "halves" : part + "s");
}

/** One, and several. Without the second it takes an s. */
const units: Record<string, [string, string?]> = {
  km: ["kilometre"], m: ["metre"], cm: ["centimetre"], mm: ["millimetre"], nm: ["nanometre"], "µm": ["micrometre"], "μm": ["micrometre"], ft: ["foot", "feet"], mi: ["mile"],
  kg: ["kilogram"], g: ["gram"], mg: ["milligram"], "µg": ["microgram"], lb: ["pound"], lbs: ["pound"], oz: ["ounce"],
  s: ["second"], sec: ["second"], ms: ["millisecond"], ns: ["nanosecond"], min: ["minute"], h: ["hour"], hr: ["hour"], hrs: ["hour"],
  Hz: ["hertz", "hertz"], kHz: ["kilohertz", "kilohertz"], MHz: ["megahertz", "megahertz"], GHz: ["gigahertz", "gigahertz"],
  N: ["newton"], J: ["joule"], kJ: ["kilojoule"], MJ: ["megajoule"], W: ["watt"], kW: ["kilowatt"], MW: ["megawatt"], kWh: ["kilowatt hour"], V: ["volt"], mV: ["millivolt"], kV: ["kilovolt"], A: ["ampere"], mA: ["milliampere"],
  Pa: ["pascal"], kPa: ["kilopascal"], atm: ["atmosphere"], K: ["kelvin", "kelvin"], C: ["coulomb"], F: ["farad"], T: ["tesla", "tesla"], "Ω": ["ohm"], "kΩ": ["kilohm"], eV: ["electronvolt"], keV: ["kiloelectronvolt"], MeV: ["megaelectronvolt"],
  L: ["litre"], l: ["litre"], mL: ["millilitre"], ml: ["millilitre"], mol: ["mole"], cal: ["calorie"], kcal: ["kilocalorie"], dB: ["decibel"], rad: ["radian"], ha: ["hectare"],
  kB: ["kilobyte"], KB: ["kilobyte"], MB: ["megabyte"], GB: ["gigabyte"], TB: ["terabyte"],
  "°C": ["degree Celsius", "degrees Celsius"], "°F": ["degree Fahrenheit", "degrees Fahrenheit"], "°": ["degree"], "%": ["percent", "percent"], mph: ["mile per hour", "miles per hour"], rpm: ["revolution per minute", "revolutions per minute"],
};
const names = Object.keys(units).sort((a, b) => b.length - a.length).join("|");
const UNIT = `(?:${names})(?:[²³]|\\^[23])?`;
/** "km/h" or "m/s²" after a number. */
function unit(written: string, many: boolean): string {
  const [top, ...under] = written.split("/");
  const say = (one: string, many: boolean) => {
    const [, name, power] = /^(.+?)(?:\^?([23²³]))?$/.exec(one)!;
    const [single, several = single + "s"] = units[name] ?? [name];
    const square = /[2²]/.test(power ?? "");
    if (!power) return many ? several : single;
    // An area or a volume, but "per second squared".
    return /^(s|h|min|ms)$/.test(name) ? single + (square ? " squared" : " cubed") : (square ? "square " : "cubic ") + (many ? several : single);
  };
  return [say(top, many), ...under.map((u) => "per " + say(u, false))].join(" ");
}

const money: Record<string, [string, string, string]> = { $: ["dollar", "dollars", "cent"], "€": ["euro", "euros", "cent"], "£": ["pound", "pounds", "penny"], "¥": ["yen", "yen", ""] };
function amount(sign: string, written: string, scale = ""): string {
  const [one, many, small] = money[sign];
  const big = { k: "thousand", K: "thousand", m: "million", M: "million", bn: "billion", B: "billion" }[scale] ?? scale;
  if (big) return cardinal(written) + " " + big + " " + many;
  const [whole, part] = written.replace(/,/g, "").split(".");
  if (part?.length !== 2 || !small) return cardinal(written) + " " + (written === "1" ? one : many);
  const cents = Number(part);
  const coins = cents ? under1000(cents) + " " + (cents === 1 ? small : small === "penny" ? "pence" : small + "s") : "";
  if (!Number(whole) && coins) return coins;
  return cardinal(whole) + " " + (whole === "1" ? one : many) + (coins && " and " + coins);
}

/** Before these a number of four digits is a year. */
const DATED = `(?:in|since|from|by|until|till|before|after|during|around|about|year|early|late|of|and|to|circa|${months.join("|")})`;
const MONTH = `(${months.join("|")})`;
const NUMBER = "\\d+(?:,\\d{3})*(?:\\.\\d+)?";
/** Not in the middle of a word, a number or a version. */
const from = "(?<![\\p{L}\\p{N}_.,])";
const rule = (source: string, flags = "gu") => new RegExp(from + source, flags);
const END = "(?![\\p{L}\\p{N}_])";
/** The end of a number: a dot or comma may follow, digits not. */
const STOP = END + "(?![.,:]\\d)";

const abbreviations: [RegExp, string][] = [
  [/\be\.g\.,?/gi, "for example,"],
  [/\bi\.e\.,?/gi, "that is,"],
  [/\betc\.(?=\s+[\p{Lu}]|\s*$)/gu, "et cetera."],
  [/\betc\./g, "et cetera"],
  [/\bvs\.?(?=\s)/gi, "versus"],
  [/\bcf\.(?=\s)/g, "compare"],
  [/\bapprox\.(?=\s)/gi, "approximately"],
  [/\bDr\.(?=\s)/g, "Doctor"],
  [/\bMr\.(?=\s)/g, "Mister"],
  [/\bMrs\.(?=\s)/g, "Missus"],
  [/\bProf\.(?=\s)/g, "Professor"],
  [/\bw\/o(?=\s)/g, "without"],
  [/\bw\/(?=\s)/g, "with "],
  [/\bFigs?\.(?=\s*\d)/gi, "figure "],
  [/\bEqs?\.(?=\s*[\d(])/gi, "equation "],
  [/\bCh\.(?=\s*\d)/g, "chapter "],
  [/\bNo\.(?=\s*\d)/g, "number "],
  [/\bpp\.(?=\s*\d)/g, "pages "],
  [/\bp\.(?=\s*\d)/g, "page "],
  [/\s&\s/g, " and "],
  [/(^|\s)#(?=\d)/g, "$1number "],
  [/(^|[\s(])[~≈](?=\s?\d)/g, "$1about "],
];

/** These words are English; elsewhere numbers are left to the voice. */
const ENGLISH = /(?:^|\s)(?:the|a|an|is|are|was|of|to|and|or|in|it|that|this|you|your|for|with|have|has|costs?|at|by|on|not|be|if|so|we|what|how|why|each|about|equals|plus|times|over)(?=$|[\s/.,;:!?])/i;
export const isEnglish = (text: string) => (text.match(/\p{L}{2,}/gu)?.length ?? 0) < 4 || ENGLISH.test(text);

export function sayNumbers(source: string): string {
  if (!isEnglish(source)) return source.replace(/\s*\/\s*/g, " ");
  let text = source;
  for (const [short, long] of abbreviations) text = text.replace(short, long);
  const swap = (source: string, say: (...found: string[]) => string, flags?: string) => (text = text.replace(rule(source, flags), (_, ...found) => say(...found)));
  const valid = (m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31;

  swap(`([$€£¥])(${NUMBER})(?:\\s?(k|K|m|M|bn|B|thousand|million|billion|trillion)${END})?`, amount);
  // Dates.
  swap(`(\\d{4})-(\\d{2})-(\\d{2})${STOP}`, (y, m, d) => (valid(+m, +d) ? months[+m - 1] + " " + ordinal(+d) + ", " + year(+y) : [y, m, d].join("-")));
  const day = "(\\d{1,2})(?:st|nd|rd|th)?";
  swap(`${day}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+(\\d{4}))?${END}`, (d, m, y) => (+d <= 31 && +d ? "the " + ordinal(+d) + " of " + m + (y ? ", " + year(+y) : "") : [d, m, y].filter(Boolean).join(" ")));
  text = text.replace(/\b(the|on the) the (?=\w+(?:-\w+)? of )/g, "$1 ");
  swap(`${MONTH}\\s+${day}(?:,?\\s+(\\d{4}))?${STOP}`, (m, d, y) => (+d <= 31 && +d ? m + " " + ordinal(+d) + (y ? ", " + year(+y) : "") : [m, d, y].filter(Boolean).join(" ")));
  swap(`(1[1-9]\\d0|20\\d0)s${END}`, (y) => (+y === 2000 ? "two thousands" : year(+y).replace(/y$/, "ies").replace(/(hundred|ten)$/, "$1s")));
  swap(`(1[1-9]\\d\\d|20\\d\\d)\\s?[–-]\\s?(1[1-9]\\d\\d|20\\d\\d)${STOP}`, (a, b) => year(+a) + " to " + year(+b));
  text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${DATED}\\s+(?:the\\s+)?)(1[1-9]\\d\\d|20\\d\\d)${STOP}(?!\\s?(?:${names}|people|times)${END})`, "giu"), (_, lead, y) => lead + year(+y));
  // Times and ratios.
  swap(`([01]?\\d|2[0-3]):([0-5]\\d)${STOP}`, (h, m) => cardinal(String(+h)) + (m === "00" ? " o’clock" : +m < 10 ? " oh " + ones[+m] : " " + under1000(+m)));
  text = text.replace(/ o’clock(\s?)(?=[ap]\.?m\b)/gi, " ");
  swap(`(\\d+):(\\d+)${STOP}`, (a, b) => cardinal(a) + " to " + cardinal(b));
  swap(`24/7${STOP}`, () => "twenty-four seven");
  // Quantities.
  const minus = "([-−])?";
  const sign = (s?: string) => (s ? "minus " : "");
  swap(`${minus}(${NUMBER})\\s?[–]\\s?(${NUMBER})`, (s, a, b) => sign(s) + a + " to " + b);
  swap(`${minus}(${NUMBER})\\s?(${UNIT}(?:/${UNIT})*)(?![\\p{L}\\p{N}_/])`, (s, n, u) => sign(s) + cardinal(n) + " " + unit(u, n !== "1"));
  swap(`(\\d+)(?:st|nd|rd|th)${END}`, (n) => ordinal(n));
  swap(`(\\d+)/(\\d+)(?![\\p{L}\\p{N}_/])(?!\\.\\d)`, fraction);
  swap(`${minus}(${NUMBER})(?![\\p{L}\\p{N}_]|[.,:]\\d|-\\p{L}{1,2}(?!\\p{L}))`, (s, n) => sign(s) + cardinal(n));
  // The words of the units that are not beside a number.
  text = text.replace(/[₀-₉]+/g, (n) => " " + cardinal([...n].map((d) => d.charCodeAt(0) - 0x2080).join("")) + " ");
  // A slash between words is a choice; the voice would take it for a sound.
  text = text.replace(/(\p{L})\/(?=\p{L})/gu, (_, a) => a + " or ").replace(/\band or or\b/g, "and or").replace(/\s*\/\s*/g, " ");
  return text.replace(/ {2,}/g, " ");
}
