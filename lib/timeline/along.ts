// What goes with something that was said, in a conversation or by dictating: the two
// pads of a chat as they are now, and pictures of how they were meanwhile.
import { leftOut, takeAlong, type Along } from "@/lib/plot/drafts";
import type { Moment } from "@/lib/schema/moments";
import type { Word } from "@/lib/schema/timeline";
import { prepareMoments, takeMoments } from "./shoot";

/** `words`: what was said, with when, and `moments`: the pictures. A typed message has neither. */
export type AlongSaid = Along & { words?: Word[]; moments?: Moment[] };
/** They have probably finished, or only have to send it. */
export const getReady = (pad: string, words: readonly Word[] = []) => prepareMoments(pad, words, leftOut(pad));
export async function takeSaid(pad: string, words: readonly Word[] = []): Promise<Omit<AlongSaid, "words">> {
  const [along, moments] = await Promise.all([takeAlong(pad), takeMoments(pad, words, leftOut(pad))]);
  return { ...along, moments };
}
