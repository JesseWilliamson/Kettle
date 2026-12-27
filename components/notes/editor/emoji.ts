// Emoji by name. A list of 35 KB, loaded when somebody asks for one.
import { gemoji } from "gemoji";

export type Emoji = { emoji: string; name: string; words: string };
let all: Emoji[] | undefined;
export const emojis = () =>
  (all ??= gemoji.map(({ emoji, names, tags, description }) => ({ emoji, name: description, words: [...names.map((n) => n.replaceAll("_", " ")), ...names, ...tags].join(" ") })));
