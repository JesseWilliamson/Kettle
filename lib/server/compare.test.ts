import { describe, expect, it } from "vitest";
import { compare, compareMeaning, type Compared } from "./compare";

const wrong = ({ parts }: Compared) => parts.filter((p) => p.why).map((p) => `${p.text || "∅"}→${p.for ?? "∅"} ${p.why}`).join(", ");
const of = (lang: string, right: string | string[], wrote: string) => {
  const c = compare(lang, [right].flat(), wrote);
  return [c.how, wrong(c)];
};

describe("a typed answer beside the right one", () => {
  const coffee = "Tôi uống cà phê sữa.";
  it.each([
    ["vi", coffee, "tôi uống cà phê sữa", "right", ""],
    ["vi", coffee, " Tôi  uống cà phê sữa !", "right", ""],
    // The tone apart from the letters' own marks.
    ["vi", coffee, "Tôi uống cà phê sửa", "marks", "sửa→sữa tone"],
    ["vi", coffee, "Tôi uống cà phê sũa", "marks", "sũa→sữa mark"],
    ["vi", coffee, "toi uong ca phe sua", "marks", "toi→Tôi mark, uong→uống mark, ca→cà tone, phe→phê mark, sua→sữa mark"],
    ["vi", "Đi đâu?", "di dau", "marks", "di→Đi mark, dau→đâu mark"],
    // Two ways to write the same.
    ["vi", "Bạn có khoẻ không?", "bạn có khỏe không", "right", ""],
    ["vi", "người Mỹ", "người mĩ", "right", ""],
    ["vi", "Cháu cảm ơn bác ạ.", "Cháu cám ơn bác ạ", "right", ""],
    ["vi", "Cám ơn bác.", "cảm ơn bác", "right", ""],
    ["vi", "Cám ơn bác.", "cam ơn bác", "marks", "cam→Cám tone"],
    ["vi", coffee, "Tôi uốn cà phê sữa", "letters", "uốn→uống letter"],
    ["vi", "cà phê", "càphê", "letters", "càphê→cà phê space"],
    ["vi", coffee, "Tôi cà phê sữa uống", "order", "∅→uống missing, uống→∅ extra"],
    ["vi", coffee, "Tôi muốn cà phê với sữa", "other", "muốn→uống word, với→∅ extra"],
    ["vi", coffee, "Tôi uống sữa", "other", "∅→cà missing, ∅→phê missing"],
    ["vi", "Tôi uống", "", "other", "∅→Tôi missing, ∅→uống missing"],
    ["es", "¿Cómo estás?", "como estas", "marks", "como→Cómo mark, estas→estás mark"],
    // One letter in a long word is a slip, in a short one it is another word.
    ["es", "Yo hablo con María.", "Yo habla con Maria", "letters", "habla→hablo letter, Maria→María mark"],
    ["es", "tu casa", "su casa", "other", "su→tu word"],
    ["en", "their friend", "thier freind", "letters", "thier→their letter, freind→friend letter"],
    ["de", "Die Straße ist groß.", "die strasse ist gross", "marks", "strasse→Straße mark, gross→groß mark"],
    ["de", "Ich stehe um sieben auf.", "Ich auf stehe um sieben.", "order", "auf→∅ extra, ∅→auf missing"],
    ["zh", "我喜欢喝咖啡。", "我喜欢喝咖啡", "right", ""],
    ["zh", "我喜欢喝咖啡。", "我喜欢咖啡", "other", "∅→喝 missing"],
    ["ja", "かぎ", "かき", "marks", "き→ぎ mark"],
    ["ar", "أنا أشرب القهوة", "انا اشرب القهوة", "marks", "انا→أنا mark, اشرب→أشرب mark"],
    // In Hindi the marks are the vowels.
    ["hi", "मैं पानी पीता हूँ", "मैं पानी पीती हूँ", "letters", "पीती→पीता letter"],
  ])("%s %s · %s", (lang, right, wrote, how, parts) => expect(of(lang, right, wrote)).toEqual([how, parts]));

  it("the nearest of several answers decides", () => {
    const c = compare("vi", ["Tôi là người Mỹ.", "Mình là người Mỹ."], "minh là người Mỹ");
    expect([c.how, c.right, wrong(c)]).toEqual(["marks", "Mình là người Mỹ.", "minh→Mình tone"]);
  });
  it("copes with the longest there can be", () => {
    const long = "我喜欢喝咖啡他在大学学习中文".repeat(21).slice(0, 300);
    const start = performance.now();
    expect(compare("zh", [long], long.replace(/咖啡/g, "茶")).how).toBe("other");
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("what they understood", () => {
  it.each([
    ["I don’t drink coffee with milk.", "i do not drink coffee with milk", "right"],
    ["It’s cold.", "it is cold", "right"],
    ["I can’t come.", "I cannot come", "right"],
    // How they spell their own language is no business of a lesson.
    ["I don’t drink water.", "I dont drink water", "right"],
    ["I do not drink water.", "i dont drink water", "right"],
    ["What’s your name?", "whats your name", "right"],
    ["What is your name?", "whats your name", "right"],
    ["We’re eating.", "were eating", "right"],
    ["I’m well.", "im well", "right"],
    ["I’d like a coffee.", "i would like a coffee", "right"],
    ["I’d like a coffee.", "id like a coffee", "right"],
    ["I’d better go home.", "I had better go home", "right"],
    ["He’s eaten already.", "he has eaten already", "right"],
    ["This is my mother’s house.", "this is my mothers house", "right"],
    ["Here’s the coffee.", "heres the coffee", "right"],
    ["Let’s go!", "lets go", "right"],
    ["Goodbye, see you sometime.", "good bye, see you some time", "right"],
    ["I live in Đà Nẵng and eat phở.", "i live in da nang and eat pho", "right"],
    ["Das ist schön.", "das ist schon", "right"],
    // Nobody here can tell a slip from another word.
    ["I drink coffee with milk.", "I drink cofee with milk", "other"],
    ["My house is big.", "my horse is big", "other"],
    ["We eat.", "I eat", "other"],
    ["I would like a coffee.", "I had a coffee", "other"],
    ["Tomorrow I’m going to Hanoi.", "I’m going to Hanoi tomorrow", "other"],
    ["The dog bites the man.", "the man bites the dog", "other"],
    // Worded differently: the teacher's to judge.
    ["I drink coffee with milk.", "I have milk coffee", "other"],
    ["Ich trinke Kaffee.", "ich trinke Kaffee", "right"],
    ["我喝咖啡。", "我喝咖啡", "right"],
    ["我喝咖啡。", "我喝茶", "other"],
    // What stands in brackets says how it is meant.
    ["Are you well? (politely, to a parent)", "Are you well?", "right"],
    ["I'm well, thank you. (the parent answering you)", "I'm well, thank you (parent to me)", "right"],
    ["Hello. (you, to her mother)", "(hello)", "right"],
    ["Are you well? (politely, to a parent)", "Have you eaten? (politely, to a parent)", "other"],
    // One word for the other.
    ["I want a coffee, thanks.", "I want a coffee, thank you.", "right"],
    ["Hello, friend.", "hi friend", "right"],
  ])("%s · %s", (meaning, wrote, how) => expect(compareMeaning(meaning, wrote).how).toBe(how));
  it("shows what is in brackets, and never marks it as missing", () => {
    expect(compareMeaning("I drink water. (to her mother)", "I drink water").right).toBe("I drink water. (to her mother)");
    const near = compareMeaning("I don’t drink water. (to her mother)", "I dont drink watr");
    expect([near.how, near.right, wrong(near)], "only the word that may be another one").toEqual(["other", "I don’t drink water. (to her mother)", "watr→water letter"]);
  });
  it("keeps what they wrote", () => expect(compareMeaning("I don’t drink.", "I do not drink").parts.map((p) => p.text)).toEqual(["I", "do", "not", "drink"]));
});
