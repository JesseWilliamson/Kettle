// The home page as a graph: what it explains, joined by the reasoning in it.
import type { Chain, Proposition } from "@/lib/schema/graph";
import type { Recall } from "@/lib/schema/knowledge";

/** Short names, as they stand around the dots: name, statement, how likely it is
    still known, and what it follows from. A "gap" was never known, and "theirs"
    is for the visitor's answer to say. */
const ideas: Record<string, [name: string, statement: string, known: number | "gap" | "theirs", from?: string[]]> = {
  roll: ["Rolling on a line", "A coin that rolls along a line as long as its own edge turns once.", 0.95],
  round: ["Going round", "A coin that slides round another with the same point touching it still turns once.", 0.9],
  two: ["Two equal coins", "A coin that rolls round an equal coin turns twice.", "theirs", ["roll", "round"]],
  four: ["A wider coin", "A coin that rolls round one three times as wide turns four times.", "gap", ["roll", "round"]],
  side: ["The near side", "The Moon always has the same side towards us.", 0.96],
  moon: ["The Moon turns", "The Moon turns once each time it goes round the Earth.", 0.84, ["side", "round"]],

  arch: ["Arches push out", "An arch turns the weight on it into a push outwards at its feet.", 0.24],
  buttress: ["Buttresses", "A buttress pushes back, so that the arch doesn’t spread.", 0.38, ["arch"]],

  octave: ["Octaves", "A note that swings twice as fast sounds an octave higher.", 0.93],
  parts: ["Swinging in parts", "A plucked string swings whole, in halves and in thirds, all at once.", 0.71],
  notes: ["Notes in a note", "One plucked string sounds several notes at once.", 0.66, ["octave", "parts"]],
  fifth: ["Why C and G fit", "C and the G above it fit together because they have higher notes in common.", "gap", ["notes"]],

  rise: ["Rising air cools", "Air cools as it rises, and cool air can hold less water.", 0.91],
  rain: ["Mountain rain", "Air that climbs a mountain drops its rain on the way up.", 0.82, ["rise"]],
  sink: ["Sinking air", "Air warms as it sinks.", 0.52],
  shadow: ["Rain shadow", "Little rain falls behind a mountain, as the air that comes down is warm and dry.", 0.56, ["rain", "sink"]],
};
/** With the forces in graph.tsx, names and lines keep clear of each other when
    they arrive in this order. A phone has room for the first of them. */
const arrival = ["round", "side", "moon", "roll", "two", "four", "buttress", "arch", "notes", "fifth", "octave", "parts", "rise", "rain", "shadow", "sink"];
export const FEW = 8;

const AT = "2026-12-01T00:00:00.000Z";
const id = (key: string) => "n_" + key;
/** The one that the question at the top is about. */
export const COIN = id("two");
const asNode = (key: string): Proposition => ({
  id: id(key), name: ideas[key][0], statement: ideas[key][1], aliases: [], createdAt: AT, provenance: [{ source: "chat:c_home", messageId: "m_home" }],
});
export const nodes = arrival.map(asNode);
/** The same to read: first what the rest follows from. `few`: also on a phone. */
export const list = Object.keys(ideas).map((key) => ({ ...asNode(key), few: arrival.indexOf(key) < FEW }));
export const chains: Chain[] = Object.entries(ideas).flatMap(([key, [, , , from]]) =>
  from ? [{ id: "r_" + key, premises: from.map(id), conclusion: id(key), createdAt: AT, provenance: [] }] : [],
);
export const recall: Record<string, Recall> = Object.fromEntries(
  Object.entries(ideas).flatMap(([key, [, , known]]) =>
    known === "theirs" ? [] : [[id(key), known === "gap" ? { now: 0, unshown: "gap", answers: 1 } : { now: known, answers: 1 }]],
  ),
);
