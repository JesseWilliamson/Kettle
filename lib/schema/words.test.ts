import { expect, it } from "vitest";
import { checkedEvent, learningEvent, metWords, wordsEvent, writes } from "@/tests/support/writing";
import { ChatEvent, Question } from "./chat";
import { WordView } from "./words";

it("the browser tests send what the server may send", () => {
  for (const question of Object.values(writes)) {
    expect(Question.parse(question)).toEqual(question);
    expect(ChatEvent.parse({ type: "question", question })).toEqual({ type: "question", question });
  }
  const events = [checkedEvent(writes.translate, { text: "Tôi uống cà phê sửa" }), checkedEvent(writes.gap, { pass: "show" }), wordsEvent(metWords()), learningEvent(), learningEvent("declined", "fr", "")];
  for (const event of events) expect(ChatEvent.parse(event)).toEqual(event);
  for (const word of metWords()) expect(WordView.parse(word)).toEqual(word);
});
