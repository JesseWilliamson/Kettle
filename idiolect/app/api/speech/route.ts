import { z } from "zod";
import { Invalid } from "@/lib/server/errors";
import { answering } from "@/lib/server/http";
import { speechFiles } from "@/lib/server/speech-files";
import { JUDGED } from "@/lib/speech/judged";
import { Lang } from "@/lib/types";

/** Where the browser gets what judges a language. */
export const POST = answering(z.object({ lang: Lang }), async ({ lang }) => {
  if (!JUDGED.includes(lang)) throw new Invalid("How that language is said can’t be judged.");
  return speechFiles(lang);
});
