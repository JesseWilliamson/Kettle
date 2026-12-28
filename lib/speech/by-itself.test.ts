import { beforeEach, expect, test, vi } from "vitest";

/** Whether somebody talks with the teacher, and how far that is. */
let state: { talking?: { phase: string }; dictating?: object };
let changed: () => void;
let quiet: boolean;
let page: { hidden: boolean; seen?: () => void };
let kept: Map<string, string>;
vi.mock("@/lib/voice", () => ({ useVoice: { getState: () => state, subscribe: (l: () => void) => ((changed = l), () => (changed = () => {})) } }));
vi.mock("./learning", () => ({ loadLearning: async () => [], learningOf: (lang: string) => ({ lang, quiet }) }));
vi.mock("@/lib/account", () => ({ preferences: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } }));

beforeEach(() => {
  vi.resetModules();
  [state, quiet, page, kept, changed] = [{}, false, { hidden: false }, new Map(), () => {}];
  vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
  vi.stubGlobal("document", {
    get hidden() {
      return page.hidden;
    },
    addEventListener: (_: string, l: () => void) => (page.seen = l),
    removeEventListener: () => (page.seen = undefined),
  });
});
const settled = () => new Promise((r) => setTimeout(r));
async function said(id = "q_1") {
  const { sayByItself } = await import("./by-itself");
  const say = vi.fn(async () => {});
  const stop = sayByItself(id, "vi", say);
  await settled();
  return { say, stop };
}

test("once, also after the page was loaded again", async () => {
  expect((await said()).say).toHaveBeenCalledTimes(1);
  expect((await said()).say).not.toHaveBeenCalled();
  vi.resetModules();
  expect((await said()).say).not.toHaveBeenCalled();
  expect((await said("q_2")).say).toHaveBeenCalledTimes(1);
});
test("after the teacher's voice, never over it", async () => {
  state = { talking: { phase: "speaking" } };
  const { say } = await said();
  state = { talking: { phase: "thinking" } };
  changed();
  expect(say).not.toHaveBeenCalled();
  state = { talking: { phase: "listening" } };
  changed();
  expect(say).toHaveBeenCalledTimes(1);
  changed();
  expect(say).toHaveBeenCalledTimes(1);
});
test("not over somebody's own words", async () => {
  state = { dictating: {} };
  const { say } = await said();
  expect(say).not.toHaveBeenCalled();
  state = {};
  changed();
  expect(say).toHaveBeenCalledTimes(1);
});
test("not in a page that nobody looks at, and not once its card is gone", async () => {
  page.hidden = true;
  const { say } = await said();
  expect(say).not.toHaveBeenCalled();
  page.hidden = false;
  page.seen!();
  expect(say).toHaveBeenCalledTimes(1);
  page.hidden = true;
  const other = await said("q_2");
  other.stop();
  page.hidden = false;
  expect(page.seen).toBeUndefined();
  expect(other.say).not.toHaveBeenCalled();
});
test("not where it was turned off, nor before the first touch, which would start it", async () => {
  quiet = true;
  expect((await said()).say).not.toHaveBeenCalled();
  quiet = false;
  vi.stubGlobal("navigator", { userActivation: { hasBeenActive: false } });
  expect((await said()).say).not.toHaveBeenCalled();
  vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
  expect((await said()).say).toHaveBeenCalledTimes(1);
});
