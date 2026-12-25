// What the model says in the stand-in app, by what the person wrote.
import { herd, herdInput } from "./pages.mjs";
import { role, say, scripted, use } from "./scripted.mjs";

const request = {
  title: "Herd immunity",
  goal: "Past a threshold of vaccination an infection can't spread.",
  brief: "People as dots on a grid; an infection passes between neighbours. A slider for the share vaccinated.",
  facts: ["With nobody vaccinated, nearly everyone is infected", "With 80 % vaccinated, almost nobody is"],
  base: "",
};
const lastText = (params) => {
  const content = params.messages.at(-1).content;
  return typeof content === "string" ? content : content.map((b) => b.text ?? "").join("\n");
};
const lastResult = (params) => params.messages.at(-1).content.find?.((b) => b.type === "tool_result");

export function clientFor({ delay = 12, wait = 0 } = {}) {
  let page1 = null;
  return scripted(
    async (params) => {
      if (role(params) === "reviewer") return [use("report_review", { problems: [] })];
      if (role(params) === "builder") {
        const asked = lastText(params);
        const source = /slower/.test(asked) ? herd.replace("Infected</span>", "Infected (slower)</span>") : herd;
        // The first try has a mistake the verifier finds.
        if (/broken first/.test(asked)) return { content: [use("submit_page", { ...herdInput, html: herd.replace('people[j] = "ill"; infected++;', 'people[j] = "ill";') })], wait };
        if (lastResult(params)) return { content: [use("fix_page", { edits: [{ find: 'people[j] = "ill";', replace: 'people[j] = "ill"; infected++;' }] })], wait };
        return { content: [use("submit_page", { ...herdInput, html: source })], wait };
      }
      const result = lastResult(params);
      if (result && !result.is_error) {
        page1 = JSON.parse(result.content).id;
        return [say(`Start with nobody vaccinated and press **Play**. Then raise it.\n\n[[${page1}]]\n\nWatch how far the red gets each time. At what point does it stop crossing the whole grid? Try to say *why* it stops, not only where. ` + "Take your time with it. ".repeat(12))];
      }
      if (result) return [say("Think of each person as a stepping stone for the infection.")];
      const asked = lastText(params);
      if (/slower/.test(asked)) return [use("create_interactive", { ...request, brief: "Make it slower.", base: page1 ?? "" })];
      if (/teach me/.test(asked)) return [use("create_interactive", { ...request, brief: request.brief + (/broken/.test(asked) ? " broken first" : "") })];
      return [say("You left it where most people were protected. What happened to the red dots?")];
    },
    { delay },
  );
}
