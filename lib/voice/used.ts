// What was really used of each pass (app/v2/voice), for the account's monthly
// budget. It goes along with the next pass that is asked for, so that it costs
// no request of its own; by itself only when none follows.
import type { VoiceUsed } from "@/lib/schema/voice";

const ALONE_MS = 60_000;
/** More than are ever waiting; the server takes this many at once. */
const MOST = 100;

export function createUsed(send: (used: VoiceUsed[], leaving?: boolean) => Promise<unknown>) {
  let waiting: VoiceUsed[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  function take() {
    clearTimeout(timer);
    timer = undefined;
    return waiting.splice(0);
  }
  function add(...used: VoiceUsed[]) {
    waiting = [...waiting, ...used].slice(-MOST);
    if (waiting.length) timer ??= setTimeout(() => void along(send).catch(() => {}), ALONE_MS);
  }
  /** Sends it with a request. The server counts each once, so what may have been
      lost on the way is sent again. */
  async function along<T>(request: (used: VoiceUsed[]) => Promise<T>): Promise<T> {
    const mine = take();
    try {
      return await request(mine);
    } catch (e) {
      add(...mine);
      throw e;
    }
  }
  return {
    /** Of one pass: seconds of sound sent, or characters. */
    add: (id: string, amount: number) => add({ id, amount }),
    along,
    /** The page may be gone in a moment. */
    leave() {
      const mine = take();
      if (mine.length) void send(mine, true).catch(() => {});
    },
  };
}
