import type { WordList } from "@/lib/schema/words";
import { signedIn } from "@/lib/server/http";

/** The words somebody has met of a language, after a change when one is given. */
export const POST = signedIn(async ({ input }): Promise<WordList> => ({ lang: String(input.lang), words: [], today: 0, due: 0 }));
