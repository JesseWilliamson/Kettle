// The server's routes, for the page.
import type { SpeechFiles, Target } from "./speech/judged";
import type { Phrase } from "./speech/schema";
import type { Coverage, DeckRequest, NewWord, Story, StoryRequest, TalkRequest, TutorTurn } from "./types";

/** Its message is for the person. `status` 0: the server wasn't reached. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  const r = await fetch("/api/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch((e) => {
    if (signal?.aborted) throw e;
    throw new ApiError("Idiolect’s server can’t be reached. Is it still running?", 0);
  });
  if (r.ok) return r;
  const message = await r.json().then((b) => b?.message, () => undefined);
  throw new ApiError(typeof message === "string" ? message : "Something went wrong. Try again.", r.status);
}
const json = async <T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> => (await post(path, body, signal)).json();

export type Status = { claude: "ready" | "missing" | "signed-out"; voice: boolean };
export const api = {
  status: (lang: string) => json<Status>("status", { lang }),
  talk: (r: TalkRequest, signal?: AbortSignal) => json<TutorTurn & { coverage: Coverage }>("talk", r, signal),
  story: (r: StoryRequest, signal?: AbortSignal) => json<Story & { coverage: Coverage }>("story", r, signal),
  deck: (r: DeckRequest) => json<{ words: NewWord[] }>("deck", r),
  say: async ({ lang, text }: Phrase) => (await post("say", { lang, text })).arrayBuffer(),
  phraseSounds: ({ lang, text }: Phrase, accent?: string) => json<{ target: Target }>("sounds", { lang, text, accent }).then((r) => r.target),
  speechFiles: (lang: string) => json<SpeechFiles>("speech", { lang }),
};
