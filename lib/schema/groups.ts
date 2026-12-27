// Groups of propositions about one topic (cloud/GRAPH.md, "Groups"). A group is
// its name: which propositions belong to it is worked out from that by meaning,
// unless the name is a filter, which goes by words.
export type Topic = {
  id: string;
  name: string;
  color: string;
  /** Ids of propositions. Of a filter none: the page finds them itself. */
  members: string[];
  /** False while nobody has judged who belongs to it: `members` is a first guess. */
  sorted: boolean;
  /** How alike it is to other groups in meaning, by their id, from -1 to 1. */
  near: Record<string, number>;
};
/** What a person decides about a group. */
export type TopicEdit = Pick<Topic, "id" | "name" | "color">;

/** The colours that new groups take, in turn. */
export const palette = ["#e07b77", "#ecae68", "#a4c97c", "#62bbad", "#73a7e9", "#b49ae9", "#e695cb"];
/** The first colour that no group has, or the one used longest ago. */
export const nextColour = (used: string[]) => palette.find((c) => !used.includes(c)) ?? palette[used.length % palette.length];

export const MAX_GROUPS = 40;
export const MAX_NAME = 80;
/** Fewer propositions than this need no groups. */
export const FEWEST = 6;
export const isColour = (value: unknown): value is string => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
export const isGroupId = (value: unknown): value is string => typeof value === "string" && /^g_[0-9A-Za-z]{12}$/.test(value);

/** Quoted words, source:, a leading - and OR say which words to look for, so meaning has no part in it. */
export const isFilter = (name: string) => /"|(^|\s)-\S|(^|\s)-?source:|\sOR\s/.test(name);
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
