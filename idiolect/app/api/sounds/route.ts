import { z } from "zod";
import { answering } from "@/lib/server/http";
import { sounds } from "@/lib/server/sounds";
import { Phrase } from "@/lib/speech/schema";

/** The sounds a phrase should have, for the judge in the browser. The recording
    never comes here. */
export const POST = answering(Phrase.pick({ lang: true, text: true }).extend({ accent: z.string().max(40).optional() }), async ({ lang, accent, text }) => ({ target: await sounds(lang, accent, text) }));
