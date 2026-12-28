// What the graph shows: propositions and reasoning chains as items and edges,
// the settings that filter and colour them, and how those are saved.
import { preferences } from "./account";
import { type Chain, type GraphSnapshot, type Proposition, type Recall } from "./api";
import { forcePosition } from "./graph-layout";
import { isFilter, type Topic } from "./schema/groups";

export type GraphItem = {
  key: string;
  label: string;
  /** Shown when pointing at the node. */
  time: number;
  /** The chance that it would be recalled now, from 0 to 1. Missing if it was never tested. */
  known?: number;
  /** Lower-case text that filters and colour groups look in. */
  text: string;
  sourceText: string;
  /** It stands for a note, not a proposition. */
  note?: true;
};
/** Each premise is linked to the conclusion. A note's link to a proposition is
    a chain too, but a flat one: neither rests on the other. */
export type GraphChain = Pick<Chain, "id" | "premises" | "conclusion"> & { flat?: true };
/** A group as it is drawn: the colour of its propositions, and its name over them. */
export type DrawnTopic = Pick<Topic, "id" | "name" | "color" | "members" | "near" | "sorted">;
export type Network = { items: GraphItem[]; chains: GraphChain[]; topics?: DrawnTopic[] };

export type ColourGroup = { query: string; color: string };
export const defaults = {
  search: "",
  orphans: true,
  notes: true,
  /** Groups from before they were stored with the account, until it has taken them over (lib/groups.ts). */
  groups: [] as ColourGroup[],
  /** What shows how well something is known: the lightness of its dot, or a colour. */
  recall: "lightness" as "lightness" | "colour" | "off",
  size: 1,
  fade: 0,
  arrows: true,
  thickness: 1,
  center: forcePosition(0.2),
  repel: 10,
  link: 1,
  distance: 250,
  rise: 0.75,
};
export type GraphSettings = typeof defaults;

export const settingsKey = "learnbetter:graph";
export function loadSettings(): GraphSettings {
  try {
    const saved = JSON.parse(preferences.getItem(settingsKey) || "{}");
    const result = { ...defaults };
    for (const k of Object.keys(defaults) as (keyof GraphSettings)[]) {
      const val = saved[k];
      if (typeof defaults[k] === typeof val && typeof val !== "object") Object.assign(result, { [k]: val });
    }
    if (Array.isArray(saved.groups))
      result.groups = saved.groups.filter(
        (g: ColourGroup) => typeof g?.query === "string" && /^#[\da-f]{6}$/i.test(g.color),
      );
    // It was two switches, both off. Settings are saved whole, so nobody need
    // have chosen that: only a colour that was switched on is kept.
    if (saved.recall === true) result.recall = "colour";
    if (!["lightness", "colour", "off"].includes(result.recall)) result.recall = defaults.recall;
    return result;
  } catch {
    return defaults;
  }
}
export function saveSettings(o: GraphSettings) {
  try {
    preferences.setItem(settingsKey, JSON.stringify(o));
  } catch {}
}

export function network(
  nodes: Proposition[],
  chains: Chain[],
  sourceName: (key: string) => string,
): Network {
  const names = new Map<string, string>();
  const name = (key: string) => {
    if (!names.has(key)) names.set(key, sourceName(key).toLowerCase());
    return names.get(key)!;
  };
  return {
    items: nodes.map((n) => ({
      key: n.id,
      label: n.name,
      time: Date.parse(n.createdAt) || 0,
      text: [n.name, n.statement, ...n.aliases].join("\n").toLowerCase(),
      sourceText: n.provenance.map((p) => name(p.source)).join("\n"),
    })),
    chains,
  };
}

// Notes and knowledge ---------------------------------------------------------
// The engine draws items, links and colour groups, and knows nothing of notes.
// A note is an item whose links lead to the propositions it holds; marks in
// `sourceText`, which nobody can type, let colour groups pick notes out and
// show how well something is known.
const mark = (name: string) => "\u0001" + name;
export type Band = "likely" | "fading" | "lost" | "learning" | "untested";
/** How well something is known, in words and colours, from hardly to well. What was never tested has none. */
export const bands: { band: Band; label: string; color: string }[] = [
  // A gap, or only explained: never known, so not forgotten either.
  { band: "learning", label: "Still to learn", color: "#b49ae9" },
  { band: "lost", label: "Probably forgotten", color: "#e07b77" },
  { band: "fading", label: "Fading", color: "#ecae68" },
  { band: "likely", label: "Likely to recall", color: "#62bbad" },
];
export const bandOf = (recall?: Recall): Band =>
  !recall ? "untested" : recall.unshown ? "learning" : recall.now >= 0.8 ? "likely" : recall.now >= 0.5 ? "fading" : "lost";

/** Only propositions have ids that start with "n_". */
export const isNote = (key?: string) => !!key && !key.startsWith("n_");
const noteKey = (source: string) => source.slice(source.indexOf(":") + 1);
/** A page with lines: a note's label says what it is without its colour. */
const page = "\u25A4 ";

/** The graph with its notes, linked to the propositions they hold, and marks for what is known. */
export function withNotes(graph: Network, snapshot: GraphSnapshot): Network {
  const { nodes, sources, notes = [], recall = {}, disputes = {}, checks = {} } = snapshot;
  const items: GraphItem[] = graph.items.map((item) => ({
    ...item,
    label: item.label + (disputes[item.key]?.some((d) => !d.dismissed) ? " \u00b7 disputed" : ""),
    known: recall[item.key]?.now,
    sourceText: item.sourceText + "\n" + mark(bandOf(recall[item.key])),
  }));
  const held = new Map<string, Set<string>>();
  for (const n of nodes) for (const { source } of n.provenance) held.set(source, (held.get(source) ?? new Set()).add(n.id));
  const links: GraphChain[] = [];
  const add = (origin: string, name: string, at: string) => {
    const key = noteKey(origin);
    for (const id of held.get(origin) ?? []) links.push({ id: "in_" + key + id, premises: [key], conclusion: id, flat: true });
    const disputed = checks[key]?.disputed;
    items.push({
      key,
      label: page + name + (disputed ? " \u00b7 " + disputed + " disputed" : ""),
      time: Date.parse(at) || 0,
      text: name.toLowerCase(),
      sourceText: name.toLowerCase() + "\n" + mark("note"),
      note: true,
    });
  };
  for (const s of sources) add("src:" + s.id, s.name, s.importedAt);
  for (const n of notes) add("note:" + n.id, n.name, n.createdAt);
  return { items, chains: [...graph.chains, ...links] };
}
type Theme = "light" | "dark";
/** Like paper: quieter than any proposition, whatever colours those have. */
const noteColours = { light: "#c9c5bb", dark: "#5d5a54" };
/**
 * Greys for 0 to 100 percent, in even steps to the eye (OKLCH lightness). The
 * better known, the further from the background. Even the first has a contrast
 * of 3:1 to it, and stands out from a note.
 */
export function greys(theme: Theme) {
  const [from, to] = theme === "light" ? [0.65, 0.22] : [0.565, 0.955];
  return Array.from({ length: 101 }, (_, i) => {
    // Without a hue, a colour's lightness is the cube root of its light.
    const light = (from + ((to - from) * i) / 100) ** 3;
    const level = Math.round(255 * (light > 0.0031308 ? 1.055 * light ** (1 / 2.4) - 0.055 : 12.92 * light));
    return "#" + level.toString(16).padStart(2, "0").repeat(3);
  });
}
const mix = (a: string, b: string, share: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - share) + parseInt(b.slice(i, i + 2), 16) * share).toString(16).padStart(2, "0")).join("");
/** A group's colour on the graph: on white it is darker, as thin lines need the contrast. */
export const hueOf = (color: string, theme: Theme) => (theme === "light" ? mix(color, "#000000", 0.28) : color.toLowerCase());
// To OKLab and back, where equal steps look equal.
const linear = (c: number) => (c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92);
const curved = (c: number) => (c > 0.0031308 ? 1.055 * c ** (1 / 2.4) - 0.055 : 12.92 * c);
function toLab(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function fromLab([L, a, b]: number[]) {
  const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  return "#" + rgb.map((c) => Math.round(255 * Math.min(1, Math.max(0, curved(Math.max(0, c))))).toString(16).padStart(2, "0")).join("");
}
/** The colour between several. Far hues give a quieter one, as paint does: a strong one would look like another group's. */
export function blended(colors: string[]) {
  if (colors.length === 1) return colors[0];
  const labs = colors.map(toLab);
  return fromLab([0, 1, 2].map((i) => (i ? 1.15 : 1) * (labs.reduce((sum, lab) => sum + lab[i], 0) / labs.length)));
}
/** The hue of something known so well, from 0 to 1: the less, the nearer to the background. */
export const faded = (hue: string, known: number, theme: Theme) => mix(hue, theme === "light" ? "#ffffff" : "#1e1e1e", 0.5 * (1 - known));
/** What the engine draws with: `groups` give their colour to dots, before their topics do. `greys` are for what has no
    topic, by how well it is known; with them, topics' colours fade in the same way. */
export type Look = GraphSettings & { greys?: string[]; theme?: Theme };
/** The settings as the engine takes them: notes and recall as colour groups. */
export function colouring(o: GraphSettings, theme: Theme): Look {
  const group = (name: string, color: string) => ({ query: 'source:"' + mark(name) + '"', color });
  return {
    ...o,
    theme,
    groups: [
      group("note", noteColours[theme]),
      ...(o.recall === "colour" ? bands.map((b) => group(b.band, b.color)) : []),
    ],
    greys: o.recall === "lightness" ? greys(theme) : undefined,
  };
}

/**
 * Matches every word or "quoted phrase" against a proposition's name,
 * statement and other phrasings. `source:name` looks at where it came from,
 * a leading - excludes, and OR separates alternatives.
 */
export function matcher(query: string): (n: GraphItem) => boolean {
  const options = query
    .split(/\sOR\s/)
    .map((part) =>
      [...part.matchAll(/(-?)(source:)?(?:"([^"]*)"|(\S+))/gi)]
        .map(([, not, source, phrase, word]) => ({
          not: !!not,
          source: !!source,
          value: (phrase ?? word).toLowerCase(),
        }))
        .filter((t) => t.value),
    )
    .filter((terms) => terms.length);
  if (!options.length) return () => true;
  return (n) =>
    options.some((terms) => terms.every((t) => (t.source ? n.sourceText : n.text).includes(t.value) !== t.not));
}

/**
 * The groups with who belongs to them among these items. A filter finds them by
 * its words, and so does a topic, beside a first guess, until it is sorted.
 */
export function topicsIn(groups: Topic[], items: GraphItem[]): DrawnTopic[] {
  const propositions = items.filter((n) => !n.note);
  return groups.flatMap(({ id, name, color, members, sorted, near }): DrawnTopic[] => {
    if (!name.trim()) return [];
    const theirs = new Set(members);
    const words = isFilter(name) || !sorted ? matcher(name) : undefined;
    const here = propositions.filter((n) => theirs.has(n.key) || words?.(n)).map((n) => n.key);
    return [{ id, name, color, near, sorted, members: here }];
  });
}

/** The part of the graph to show. The open proposition always stays. */
export function filter(data: Network, o: GraphSettings, open = ""): Network {
  const test = matcher(o.search);
  const allowed = new Set<string>();
  for (const n of data.items) if (!n.note && (n.key === open || test(n))) allowed.add(n.key);
  if (o.notes) {
    // A note stays with what it holds. One that holds nothing is an orphan.
    const holds = new Set<string>();
    const kept = new Set<string>();
    for (const n of data.items) if (n.note && o.search && test(n)) kept.add(n.key);
    for (const c of data.chains)
      if (isNote(c.premises[0])) {
        holds.add(c.premises[0]);
        if (allowed.has(c.conclusion)) kept.add(c.premises[0]);
      }
    for (const n of data.items) if (n.note && (kept.has(n.key) || (!o.search && !holds.has(n.key)))) allowed.add(n.key);
  }
  // A chain with a hidden premise would read as a different argument.
  const chains = data.chains.filter((c) => allowed.has(c.conclusion) && c.premises.every((p) => allowed.has(p)));
  const linked = new Set(chains.flatMap((c) => [...c.premises, c.conclusion]));
  return {
    items: data.items.filter((n) => allowed.has(n.key) && (o.orphans || linked.has(n.key) || n.key === open)),
    chains,
  };
}
