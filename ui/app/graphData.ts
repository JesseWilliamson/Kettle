// What the graph shows: propositions and reasoning chains as items and edges,
// the settings that filter and colour them, and how those are saved.
import { preferences } from "../../account";
import { type Chain, type Proposition } from "./api";
import { forcePosition } from "./graphLayout";

export type GraphItem = {
  key: string;
  label: string;
  /** Shown when pointing at the node. */
  title: string;
  time: number;
  /** Where in the order of sources its first source comes. */
  source: number;
  /** Lower-case text that filters and colour groups look in. */
  text: string;
  sourceText: string;
};
/** A chain with one premise is a link; with more, a junction joins them. */
export type GraphChain = Pick<Chain, "id" | "premises" | "conclusion">;
export type Network = { items: GraphItem[]; chains: GraphChain[] };

export const palette = ["#e07b77", "#ecae68", "#a4c97c", "#62bbad", "#73a7e9", "#b49ae9", "#e695cb"];

export type ColourGroup = { query: string; color: string };
export const defaults = {
  search: "",
  orphans: true,
  groups: [] as ColourGroup[],
  sources: true,
  size: 1,
  fade: 0,
  arrows: true,
  thickness: 1,
  center: forcePosition(0.2),
  repel: 10,
  link: 1,
  distance: 250,
};
export type GraphSettings = typeof defaults;

export const settingsKey = "fillament:graph";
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

export const firstSource = (n: Proposition) => n.provenance[0]?.source || "";
/**
 * Sources by how many propositions first came from each, largest first. Ones
 * already in `before` keep their place, so live updates don't swap colours.
 */
export function orderSources(nodes: Proposition[], before: string[] = []) {
  const sizes = new Map<string, number>();
  for (const n of nodes) sizes.set(firstSource(n), (sizes.get(firstSource(n)) || 0) + 1);
  const kept = before.filter((k) => sizes.has(k));
  const added = [...sizes.keys()].filter((k) => !kept.includes(k));
  return [...kept, ...added.sort((a, b) => sizes.get(b)! - sizes.get(a)! || a.localeCompare(b))];
}
export function network(
  nodes: Proposition[],
  chains: Chain[],
  order: string[],
  sourceName: (key: string) => string,
): Network {
  const slot = new Map(order.map((k, i) => [k, i]));
  const names = new Map<string, string>();
  const name = (key: string) => {
    if (!names.has(key)) names.set(key, sourceName(key).toLowerCase());
    return names.get(key)!;
  };
  return {
    items: nodes.map((n) => ({
      key: n.id,
      label: n.name,
      title: n.statement,
      time: Date.parse(n.createdAt) || 0,
      source: slot.get(firstSource(n)) ?? 0,
      text: [n.name, n.statement, ...n.aliases].join("\n").toLowerCase(),
      sourceText: n.provenance.map((p) => name(p.source)).join("\n"),
    })),
    chains,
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

/** The part of the graph to show. The open proposition always stays. */
export function filter(data: Network, o: GraphSettings, open = ""): Network {
  const test = matcher(o.search);
  const allowed = new Set<string>();
  for (const n of data.items) if (n.key === open || test(n)) allowed.add(n.key);
  // A chain with a hidden premise would read as a different argument.
  const chains = data.chains.filter((c) => allowed.has(c.conclusion) && c.premises.every((p) => allowed.has(p)));
  const linked = new Set(chains.flatMap((c) => [...c.premises, c.conclusion]));
  return {
    items: data.items.filter((n) => allowed.has(n.key) && (o.orphans || linked.has(n.key) || n.key === open)),
    chains,
  };
}
