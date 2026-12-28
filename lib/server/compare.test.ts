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
    ["I drink coffee with milk.", "I drink cofee with milk", "letters"],
    // Worded differently: the teacher's to judge.
    ["I drink coffee with milk.", "I have milk coffee", "other"],
    ["Ich trinke Kaffee.", "ich trinke Kaffee", "right"],
    ["我喝咖啡。", "我喝咖啡", "right"],
    ["我喝咖啡。", "我喝茶", "other"],
  ])("%s · %s", (meaning, wrote, how) => expect(compareMeaning(meaning, wrote).how).toBe(how));
  it("keeps what they wrote", () => expect(compareMeaning("I don’t drink.", "I do not drink").parts.map((p) => p.text)).toEqual(["I", "do", "not", "drink"]));
});
