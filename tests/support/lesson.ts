// A chat that ends with something to write in a language being learnt.
import type { Opened, OpenOptions } from "./app";
import { speaking } from "./ear";
import { ask } from "./questions";
import { writes } from "./writing";

type Name = keyof typeof writes;
/** `question`: one of `writes`, without the words it introduces unless `fresh` is set. */
export async function askToWrite(open: (o?: OpenOptions) => Promise<Opened>, name: Name, { fresh = false, more = {}, ...options }: OpenOptions & { fresh?: boolean; more?: object; answer?: any; typed?: string } = {}) {
  const { fresh: words, ...plain } = writes[name] as any;
  const question = { ...plain, ...(fresh && words && { fresh: words }), ...more };
  const asked = await ask(open, question, { ...speaking(), pad: "closed", ...options });
  const { form, page } = asked;
  return {
    ...asked,
    question,
    /** Of every task but the gap. */
    field: form.getByRole("textbox", { name: "Your answer" }),
    gap: (n?: number) => form.getByRole("textbox", { name: n ? new RegExp(`^Gap ${n} of`) : "The missing word" }),
    check: form.getByRole("button", { name: "Check" }),
    show: form.getByRole("button", { name: "Show answer" }),
    later: form.getByRole("button", { name: "Can’t listen now" }),
    listen: form.getByRole("button", { name: "Listen", exact: true }),
    /** What the page has sent of the last answer. */
    sent: () => page.evaluate(() => null).then(() => asked.answers().at(-1)),
  };
}
