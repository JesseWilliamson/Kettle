// What the home page makes of a visitor's answer. The replies were written
// beforehand: the page asks nothing of the server, and says so.
import { create } from "zustand";
import type { Answer } from "@/lib/schema/chat";
import { RIGHT } from "./lesson";

/** What the visitor answered. Other parts of the page take it up. */
export const useLesson = create<{ answer?: Answer }>()(() => ({}));

/** The cases the teacher tells apart ("Reading an answer" in lib/server/teacher.ts),
    but for a wrong reason, which only their reasoning would show. */
export type Case = "right" | "doubted" | "wrong" | "misconceived" | "unknown";
export function caseOf({ choice, confidence = 0 }: Answer): Case {
  if (choice === "unknown") return "unknown";
  const sure = confidence >= 70;
  return choice === RIGHT ? (sure ? "right" : "doubted") : sure ? "misconceived" : "wrong";
}
/** As in the app, a right answer given with less than half a certainty doesn't show it. */
export const shows = ({ choice, confidence = 0 }: Answer) => choice === RIGHT && confidence >= 50;

/** What a teacher would say, by the same rules: first whether it is right. */
export function reply(answer: Answer): string[] {
  const { choice, confidence = 0 } = answer;
  switch (caseOf(answer)) {
    case "unknown":
      return [
        "Fine, then let’s start from something you do know. A coin that rolls along a straight line as long as its own edge turns exactly once.",
        "Here the line is bent into a circle. Does that change anything? Roll the coin, and count how often its arrow points up again.",
      ];
    case "right":
      return [
        "Yes, two. Can you say where the second turn comes from? The edges are equally long, so rolling accounts for only one of them.",
        "Roll the coin and look for the other.",
      ];
    case "doubted":
      return [
        `Yes, it is two. You were only ${confidence} % sure, so here is why you can trust it.`,
        "The edges are equally long, so rolling accounts for one turn. The other comes from going round. Roll the coin and you can see them add up.",
      ];
  }
  if (choice === 0)
    return ["Not quite, though half a turn is just what you would see a quarter of the way round. Roll the coin that far, look at its arrow, and then keep going."];
  if (choice === 3)
    return [
      "Not quite. The answer does change when one coin is bigger than the other. These two are equal, and then it is the same for every size.",
      "Roll the coin all the way round, and count how often its arrow points up again.",
    ];
  return [
    confidence >= 70
      ? `Not quite, and you were ${confidence} % sure, so this one is worth taking apart.`
      : `Not quite. You were ${confidence} % sure, and right to have doubts.`,
    "One is the natural answer: the edges are equally long, so the coin rolls off its own edge exactly once. That part is true. Now roll it yourself, and count how often its arrow points up again.",
  ];
}
