// Stored pages: one object per version, so a message always shows the version
// it was written with. Versions are found by counting up, which needs no index
// and lets two changes at once each take the next free number.
import { randomInt } from "node:crypto";
import type { PageState, Reason, Vote } from "@/lib/schema/interactive";
import type { Interactive } from "./types";

/** The four S3 operations this needs; `files` in chat.ts's wiring note. */
export type Files = {
  read(key: string): Promise<string | null>;
  /** Resolves to false when `fresh` and the key exists. */
  write(key: string, body: string, options?: { fresh?: boolean }): Promise<boolean>;
  remove(keys: string[]): Promise<void>;
};
export type Feedback = { vote: Vote; reason?: Reason; at: string };

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const newInteractiveId = () => "i_" + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");
const MAX_VERSIONS = 200;

export function createStore(files: Files) {
  const folder = (account: string, id: string) => {
    if (!/^[a-f0-9]{64}$/.test(account) || !/^i_[0-9A-Za-z]{12}$/.test(id)) throw Error("Invalid key");
    return `v2/${account}/interactives/${id}/`;
  };
  const load = async <T>(key: string) => {
    const text = await files.read(key);
    return text === null ? null : (JSON.parse(text) as T);
  };
  const get = async (account: string, id: string, version: number) => load<Interactive>(folder(account, id) + version + ".json");
  /** Stores the page under the next free version after `from`. */
  async function add(account: string, page: Omit<Interactive, "version">, from = 0): Promise<Interactive> {
    for (let version = from + 1; version <= MAX_VERSIONS; version++) {
      const saved = { ...page, version };
      if (await files.write(folder(account, page.id) + version + ".json", JSON.stringify(saved), { fresh: true })) return saved;
    }
    throw Error("Too many versions");
  }
  const getState = (account: string, id: string, version: number) => load<PageState>(folder(account, id) + version + ".state.json");
  const putState = (account: string, id: string, version: number, state: PageState) =>
    files.write(folder(account, id) + version + ".state.json", JSON.stringify(state));
  const getFeedback = (account: string, id: string, version: number) => load<Feedback>(folder(account, id) + version + ".feedback.json");
  const putFeedback = (account: string, id: string, version: number, feedback: Feedback) =>
    files.write(folder(account, id) + version + ".feedback.json", JSON.stringify(feedback));
  async function remove(account: string, id: string) {
    const keys: string[] = [];
    for (let version = 1; version <= MAX_VERSIONS && (await files.read(folder(account, id) + version + ".json")) !== null; version++)
      for (const end of [".json", ".state.json", ".feedback.json"]) keys.push(folder(account, id) + version + end);
    if (keys.length) await files.remove(keys);
  }
  return { get, add, getState, putState, getFeedback, putFeedback, remove };
}
export type Store = ReturnType<typeof createStore>;
